import os
import joblib
import numpy as np
import pandas as pd
import shap
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.neighbors import NearestNeighbors
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

DATA_PATH = os.path.join("data", "cleaned_pune_housing.csv")
MODEL_DIR = "models"
BUNDLE_PATH = os.path.join(MODEL_DIR, "model_bundle.pkl")


def main():
    if not os.path.exists(DATA_PATH):
        raise FileNotFoundError(
            f"Cleaned dataset not found at '{DATA_PATH}'. Run src/clean_data.py first."
        )

    df = pd.read_csv(DATA_PATH)
    if "price_per_sqft" not in df.columns:
        df["price_per_sqft"] = (df["price"] * 100000) / df["total_sqft"]

    cat_cols = ["site_location", "area_type"]
    num_cols = ["total_sqft", "bhk", "bath", "balcony"]
    feature_cols = cat_cols + num_cols

    X = df[feature_cols].copy()
    y = df["price"].copy()

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                cat_cols,
            ),
            ("num", StandardScaler(), num_cols),
        ]
    )

    # 1. Benchmark all 4 models for the AI Model Lab
    models = {
        "Linear Regression": LinearRegression(),
        "Ridge Regression": Ridge(alpha=1.0),
        "Random Forest": RandomForestRegressor(
            n_estimators=100, random_state=42, n_jobs=-1
        ),
        "Gradient Boosting": GradientBoostingRegressor(
            n_estimators=200, random_state=42
        ),
    }

    metrics = []
    trained_pipelines = {}

    print("\n--- Model Benchmarks (80/20 Split) ---")
    for name, regressor in models.items():
        pipe = Pipeline(
            steps=[("preprocessor", preprocessor), ("regressor", regressor)]
        )
        pipe.fit(X_train, y_train)
        preds = pipe.predict(X_test)

        r2 = float(r2_score(y_test, preds))
        mae = float(mean_absolute_error(y_test, preds))
        rmse = float(np.sqrt(mean_squared_error(y_test, preds)))

        metrics.append(
            {
                "model": name,
                "r2": round(r2, 4),
                "mae": round(mae, 2),
                "rmse": round(rmse, 2),
                "selected": name == "Gradient Boosting",
            }
        )
        trained_pipelines[name] = pipe
        print(f"{name:20s} | R²: {r2:.4f} | MAE: ₹{mae:.2f} L | RMSE: ₹{rmse:.2f} L")

    # 2. Extract winning Gradient Boosting pipeline & SHAP TreeExplainer
    best_pipeline = trained_pipelines["Gradient Boosting"]
    fitted_preprocessor = best_pipeline.named_steps["preprocessor"]
    fitted_gbr = best_pipeline.named_steps["regressor"]
    feature_names = fitted_preprocessor.get_feature_names_out().tolist()

    print("\nFitting SHAP TreeExplainer...")
    shap_explainer = shap.TreeExplainer(fitted_gbr)

    # 3. Fit k-NN Comparable Homes index on the full cleaned dataset
    print("Fitting k-NN Comparable Homes index...")
    X_all_transformed = fitted_preprocessor.transform(X)
    knn_model = NearestNeighbors(n_neighbors=5, metric="euclidean")
    knn_model.fit(X_all_transformed)

    comparable_records = df[
        [
            "site_location",
            "area_type",
            "total_sqft",
            "bhk",
            "bath",
            "balcony",
            "price",
            "price_per_sqft",
        ]
    ].to_dict(orient="records")

    # 4. Pre-compute Market Insights (Locality Tiers, BHK stats, Area Type stats)
    loc_stats = (
        df.groupby("site_location")
        .agg(
            listings=("price", "count"),
            median_price=("price", "median"),
            median_pps=("price_per_sqft", "median"),
            avg_pps=("price_per_sqft", "mean"),
        )
        .reset_index()
    )

    q33 = loc_stats["median_pps"].quantile(0.33)
    q66 = loc_stats["median_pps"].quantile(0.66)

    def assign_tier(pps):
        if pps <= q33:
            return "Affordable"
        elif pps <= q66:
            return "Mid-Segment"
        return "Luxury"

    loc_stats["tier"] = loc_stats["median_pps"].apply(assign_tier)
    loc_stats = loc_stats.sort_values("median_pps", ascending=False)

    bhk_stats = (
        df.groupby("bhk")
        .agg(
            count=("price", "count"),
            avg_price=("price", "mean"),
            median_price=("price", "median"),
            avg_sqft=("total_sqft", "mean"),
        )
        .reset_index()
        .to_dict(orient="records")
    )

    area_stats = (
        df.groupby("area_type")
        .agg(
            count=("price", "count"),
            avg_price=("price", "mean"),
            avg_pps=("price_per_sqft", "mean"),
        )
        .reset_index()
        .to_dict(orient="records")
    )

    # 5. Bundle everything into a single compressed joblib file
    os.makedirs(MODEL_DIR, exist_ok=True)
    best_mae = next(m["mae"] for m in metrics if m["selected"])
    best_r2 = next(m["r2"] for m in metrics if m["selected"])

    bundle = {
        "model": best_pipeline,
        "shap_explainer": shap_explainer,
        "feature_names": feature_names,
        "knn_model": knn_model,
        "comparable_records": comparable_records,
        "metrics": metrics,
        "best_mae": best_mae,
        "best_r2": best_r2,
        "metadata": {
            "locations": sorted(X["site_location"].unique().tolist()),
            "area_types": sorted(X["area_type"].unique().tolist()),
            "bounds": {
                "total_sqft": [int(X["total_sqft"].min()), int(X["total_sqft"].max())],
                "bhk": [int(X["bhk"].min()), int(X["bhk"].max())],
                "bath": [int(X["bath"].min()), int(X["bath"].max())],
                "balcony": [int(X["balcony"].min()), int(X["balcony"].max())],
            },
            "total_records": int(len(df)),
        },
        "insights": {
            "localities": loc_stats.round(2).to_dict(orient="records"),
            "bhk_distribution": bhk_stats,
            "area_type_comparison": area_stats,
        },
    }

    joblib.dump(bundle, BUNDLE_PATH, compress=3)
    size_mb = os.path.getsize(BUNDLE_PATH) / (1024 * 1024)
    print(f"\nSaved '{BUNDLE_PATH}' successfully ({size_mb:.2f} MB).")


if __name__ == "__main__":
    main()
