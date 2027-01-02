# NestWorth AI — Explainable Property Valuation Platform

**Live Demo:** *(Add your Render URL here after deployment)*  
**API Docs:** `https://<your-render-url>/docs`

NestWorth AI is an explainable machine learning web application for residential property valuation, deal analysis, and acquisition cost transparency—piloted on **7,541 cleaned Pune housing records** across **97 localities**.

## Key Features
- **AI Price Predictor:** Estimates fair market value (₹ Lakhs), ₹/sq.ft. rate, and a ±MAE confidence range using a tuned Gradient Boosting Regressor.
- **Buyer / Seller Mode & Deal Advisor:** Classifies seller asking prices (*Undervalued Deal*, *Fair Market Value*, *Overpriced*) on a visual spectrum bar, or switches to *Suggested Listing Price* framing for sellers.
- **Explainable AI (SHAP):** Breaks down every prediction into exact rupee feature contributions.
- **Comparable Historical Sales (k-NN):** Retrieves the top 5 most similar historical Pune sales in feature space.
- **Maharashtra All-In Cost & EMI:** Calculates PMC/PCMC (7%) vs. Gram Panchayat (4%) stamp duty, 1% woman-buyer concession, registration (capped at ₹30,000), GST (0% ready vs. 5% under-construction), parking, and monthly EMI.
- **Market Insights & AI Model Lab:** Locality tier index (Affordable / Mid-Segment / Luxury), BHK & area-type charts, and 4-model test benchmarks.

## Verified Model Benchmarks (80/20 Split)
| Model | Test R² | MAE (₹ Lakhs) | RMSE (₹ Lakhs) |
| :--- | :---: | :---: | :---: |
| **Gradient Boosting (Selected)** | **0.8569** | **₹15.89 L** | **₹26.33 L** |
| Random Forest | 0.8489 | ₹16.18 L | ₹27.05 L |
| Ridge Regression | 0.8068 | ₹17.88 L | ₹30.60 L |
| Linear Regression | 0.8068 | ₹17.89 L | ₹30.60 L |

## Run Locally
```bash
git clone [https://github.com/Matin-x2/pune-house-price-ai.git](https://github.com/Matin-x2/pune-house-price-ai.git)
cd pune-house-price-ai
python -m venv .venv
# Windows: .venv\Scripts\Activate.ps1 | macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python src/train_model.py
uvicorn src.api:app --reload
