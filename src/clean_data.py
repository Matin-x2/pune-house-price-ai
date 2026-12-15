from pathlib import Path
import numpy as np
import pandas as pd


def convert_sqft_to_num(value):
  """Convert square footage strings (including ranges like '2100 - 2850') to float."""
  tokens = str(value).split("-")
  if len(tokens) == 2:
    try:
      return (float(tokens[0].strip()) + float(tokens[1].strip())) / 2
    except ValueError:
      return None
  try:
    return float(value)
  except ValueError:
    return None


def remove_pps_outliers(df: pd.DataFrame) -> pd.DataFrame:
  """Keep properties within 1 standard deviation of mean price/sq.ft. per locality."""
  valid_frames = []
  for _, group in df.groupby("site_location"):
    mean_pps = np.mean(group["price_per_sqft"])
    std_pps = np.std(group["price_per_sqft"])
    if std_pps == 0 or len(group) < 5:
      valid_frames.append(group)
    else:
      filtered = group[
          (group["price_per_sqft"] > (mean_pps - std_pps))
          & (group["price_per_sqft"] <= (mean_pps + std_pps))
      ]
      valid_frames.append(filtered)
  return pd.concat(valid_frames, ignore_index=True)


def remove_bhk_outliers(df: pd.DataFrame) -> pd.DataFrame:
  """Remove apartments priced lower per sq.ft. than the mean of a smaller BHK in the same area."""
  exclude_indices = np.array([], dtype=int)
  for _, loc_df in df.groupby("site_location"):
    bhk_stats = {
        bhk: {
            "mean": np.mean(bhk_df["price_per_sqft"]),
            "count": len(bhk_df),
        }
        for bhk, bhk_df in loc_df.groupby("bhk")
    }
    for bhk, bhk_df in loc_df.groupby("bhk"):
      smaller_bhk = bhk_stats.get(bhk - 1)
      if smaller_bhk and smaller_bhk["count"] > 5:
        bad_rows = bhk_df[
            bhk_df["price_per_sqft"] < smaller_bhk["mean"]
        ].index.values
        exclude_indices = np.append(exclude_indices, bad_rows)
  return df.drop(exclude_indices, axis="index")


def clean_housing_data(input_path: Path, output_path: Path) -> pd.DataFrame:
  df = pd.read_csv(input_path)
  print(f"1. Raw dataset rows             : {len(df)}")

  # Drop high-missing/non-generalizable columns and rows with missing core values
  df = df.drop(columns=["society", "availability"])
  df = df.dropna(subset=["size", "bath", "site_location"]).copy()

  # Impute balconies and extract numeric BHK and square footage
  df["balcony"] = df["balcony"].fillna(df["balcony"].median())
  df["bhk"] = df["size"].apply(lambda x: int(str(x).split(" ")[0]))
  df["site_location"] = df["site_location"].str.strip()
  df["total_sqft"] = df["total_sqft"].apply(convert_sqft_to_num)
  df = df.dropna(subset=["total_sqft"]).copy()
  print(f"2. After parsing sqft & nulls   : {len(df)}")

  # Domain-rule filtering (>= 300 sq.ft. per bedroom, realistic bath count)
  df = df[df["total_sqft"] / df["bhk"] >= 300].copy()
  df["price_per_sqft"] = (df["price"] * 100000) / df["total_sqft"]
  df = remove_pps_outliers(df)
  df = remove_bhk_outliers(df)
  df = df[df["bath"] <= df["bhk"] + 2].copy()
  print(f"3. After outlier removal        : {len(df)}")

  # Keep final modeling columns
  final_cols = [
      "site_location",
      "area_type",
      "total_sqft",
      "bhk",
      "bath",
      "balcony",
      "price_per_sqft",
      "price",
  ]
  df = df[final_cols].reset_index(drop=True)

  output_path.parent.mkdir(parents=True, exist_ok=True)
  df.to_csv(output_path, index=False)
  print(f"Saved cleaned dataset to        : {output_path}")
  return df


if __name__ == "__main__":
  raw_file = Path("data/Pune house data.csv")
  cleaned_file = Path("data/cleaned_pune_housing.csv")
  clean_housing_data(raw_file, cleaned_file)