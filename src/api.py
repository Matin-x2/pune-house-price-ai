import os
from typing import Optional
import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BUNDLE_PATH = os.path.join("models", "model_bundle.pkl")

if not os.path.exists(BUNDLE_PATH):
    raise FileNotFoundError(
        f"Model bundle not found at '{BUNDLE_PATH}'. Run 'python src/train_model.py' first."
    )

# Load ML bundle once at startup (fast inference, low RAM)
bundle = joblib.load(BUNDLE_PATH)
model = bundle["model"]
preprocessor = model.named_steps["preprocessor"]
shap_explainer = bundle["shap_explainer"]
feature_names = bundle["feature_names"]
knn_model = bundle["knn_model"]
comparable_records = bundle["comparable_records"]
best_mae = bundle["best_mae"]
best_r2 = bundle["best_r2"]

app = FastAPI(
    title="NestWorth AI API",
    description="Explainable ML Property Valuation, SHAP Attribution & k-NN Comparables",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class PropertyInput(BaseModel):
    site_location: str = Field(..., examples=["Baner"])
    area_type: str = Field(..., examples=["Super built-up  Area"])
    total_sqft: float = Field(..., gt=100, le=30000, examples=[1250])
    bhk: int = Field(..., ge=1, le=15, examples=[3])
    bath: int = Field(..., ge=1, le=15, examples=[3])
    balcony: int = Field(..., ge=0, le=5, examples=[2])
    asking_price: Optional[float] = Field(None, gt=0, examples=[95.0])


def to_dataframe(data: PropertyInput) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "site_location": data.site_location.strip(),
                "area_type": data.area_type.strip(),
                "total_sqft": float(data.total_sqft),
                "bhk": int(data.bhk),
                "bath": int(data.bath),
                "balcony": int(data.balcony),
            }
        ]
    )


@app.get("/api/metadata")
def get_metadata():
    return bundle["metadata"]


@app.get("/api/insights")
def get_insights():
    return bundle["insights"]


@app.get("/api/metrics")
def get_metrics():
    return {
        "best_model": "Gradient Boosting",
        "best_r2": best_r2,
        "best_mae": best_mae,
        "models": bundle["metrics"],
    }


@app.post("/api/predict")
def predict_price(payload: PropertyInput):
    df_in = to_dataframe(payload)
    predicted_price = float(model.predict(df_in)[0])
    predicted_price = max(predicted_price, 1.0)

    price_per_sqft = (predicted_price * 100000) / payload.total_sqft
    range_low = max(1.0, predicted_price - best_mae)
    range_high = predicted_price + best_mae

    # Deal Advisor logic (when optional asking price is provided)
    deal_advisor = None
    if payload.asking_price is not None:
        diff = predicted_price - payload.asking_price
        diff_pct = (diff / payload.asking_price) * 100
        if diff_pct >= 5.0:
            status = "Undervalued Deal"
            verdict = f"Estimated value is {diff_pct:.1f}% higher than asking price."
        elif diff_pct <= -5.0:
            status = "Overpriced"
            verdict = f"Asking price is {abs(diff_pct):.1f}% above estimated market value."
        else:
            status = "Fair Market Value"
            verdict = "Asking price aligns closely with estimated market value."

        deal_advisor = {
            "asking_price": round(payload.asking_price, 2),
            "difference_lakhs": round(diff, 2),
            "difference_pct": round(diff_pct, 1),
            "status": status,
            "verdict": verdict,
        }

    # Live input guardrails
    warnings = []
    sqft_per_bhk = payload.total_sqft / payload.bhk
    if sqft_per_bhk < 300:
        warnings.append(
            f"Unusually compact layout ({sqft_per_bhk:.0f} sq.ft./BHK; typical minimum is 300 sq.ft./BHK)."
        )
    if payload.bath > payload.bhk + 2:
        warnings.append("Bathroom count is unusually high relative to BHK.")

    return {
        "predicted_price": round(predicted_price, 2),
        "price_per_sqft": round(price_per_sqft, 0),
        "confidence_range": {
            "low": round(range_low, 2),
            "high": round(range_high, 2),
            "mae": best_mae,
        },
        "model_r2": best_r2,
        "deal_advisor": deal_advisor,
        "warnings": warnings,
    }


@app.post("/api/explain")
def explain_prediction(payload: PropertyInput):
    df_in = to_dataframe(payload)
    X_transformed = preprocessor.transform(df_in)

    raw_shap = np.asarray(shap_explainer.shap_values(X_transformed)).flatten()
    base_value = float(np.asarray(shap_explainer.expected_value).flatten()[0])
    predicted_price = float(model.predict(df_in)[0])

    # Aggregate one-hot encoded columns back into 6 human-readable features
    grouped = {
        f"Locality ({payload.site_location})": 0.0,
        f"Area Type ({payload.area_type})": 0.0,
        f"Total Area ({int(payload.total_sqft)} sq.ft.)": 0.0,
        f"Bedrooms ({payload.bhk} BHK)": 0.0,
        f"Bathrooms ({payload.bath})": 0.0,
        f"Balconies ({payload.balcony})": 0.0,
    }

    for fname, val in zip(feature_names, raw_shap):
        if fname.startswith("cat__site_location_"):
            grouped[f"Locality ({payload.site_location})"] += float(val)
        elif fname.startswith("cat__area_type_"):
            grouped[f"Area Type ({payload.area_type})"] += float(val)
        elif fname == "num__total_sqft":
            grouped[f"Total Area ({int(payload.total_sqft)} sq.ft.)"] += float(val)
        elif fname == "num__bhk":
            grouped[f"Bedrooms ({payload.bhk} BHK)"] += float(val)
        elif fname == "num__bath":
            grouped[f"Bathrooms ({payload.bath})"] += float(val)
        elif fname == "num__balcony":
            grouped[f"Balconies ({payload.balcony})"] += float(val)

    contributions = [
        {"feature": k, "impact_lakhs": round(v, 2)}
        for k, v in sorted(grouped.items(), key=lambda x: abs(x[1]), reverse=True)
    ]

    return {
        "base_value": round(base_value, 2),
        "predicted_price": round(predicted_price, 2),
        "contributions": contributions,
    }


@app.post("/api/comparables")
def get_comparables(payload: PropertyInput):
    df_in = to_dataframe(payload)
    X_transformed = preprocessor.transform(df_in)

    distances, indices = knn_model.kneighbors(X_transformed, n_neighbors=5)
    results = []
    for dist, idx in zip(distances[0], indices[0]):
        rec = dict(comparable_records[int(idx)])
        similarity = round(100.0 / (1.0 + float(dist)), 1)
        rec["similarity_pct"] = similarity
        rec["price"] = round(float(rec["price"]), 2)
        rec["price_per_sqft"] = round(float(rec["price_per_sqft"]), 0)
        results.append(rec)

    return {"comparables": results}


# Serve frontend static files when static/index.html is added next
if os.path.isdir("static"):
    app.mount("/static", StaticFiles(directory="static"), name="static")

    @app.get("/")
    def serve_frontend():
        index_path = os.path.join("static", "index.html")
        if os.path.exists(index_path):
            return FileResponse(index_path)
        raise HTTPException(status_code=404, detail="Frontend not built yet.")
