import json
import uuid
import os
import zipfile
import tempfile
import csv
import io
from typing import Dict, Any, List
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

# Try to import geopandas for Shapefile support
try:
    import geopandas as gpd
except ImportError:
    gpd = None

# Try to import pandas for Excel support
try:
    import pandas as pd
except ImportError:
    pd = None

app = FastAPI()

# In-memory storage for our GeoJSON FeatureCollection
# In a real app, you would use PostGIS or SQLite
db: Dict[str, Any] = {
    "type": "FeatureCollection",
    "features": []
}

# Pydantic model for updating attributes
class AttributeUpdate(BaseModel):
    properties: Dict[str, Any]

# Pydantic model for adding a new point
class NewPoint(BaseModel):
    lat: float
    lng: float
    properties: Dict[str, Any] = {}

@app.get("/api/features")
async def get_features():
    """Return the current GeoJSON."""
    return db

@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """Handle GeoJSON, Shapefile (zipped), CSV, or Excel uploads."""
    try:
        filename = file.filename.lower()
        data = None

        if filename.endswith(".zip"): # Shapefile
            if not gpd:
                raise HTTPException(status_code=500, detail="Geopandas not installed on server")
            
            # Handle Shapefile (Zip)
            with tempfile.TemporaryDirectory() as tmpdir:
                zip_path = os.path.join(tmpdir, file.filename)
                with open(zip_path, "wb") as f:
                    f.write(await file.read())
                
                with zipfile.ZipFile(zip_path, "r") as zip_ref:
                    zip_ref.extractall(tmpdir)
                
                # Find .shp file
                shp_files = [f for f in os.listdir(tmpdir) if f.endswith(".shp")]
                if not shp_files:
                    raise HTTPException(status_code=400, detail="No .shp file found in ZIP")
                
                gdf = gpd.read_file(os.path.join(tmpdir, shp_files[0]))
                # Convert to EPSG:4326 (Lat/Lon) for Web Mapping
                if gdf.crs and gdf.crs.to_string() != "EPSG:4326":
                    gdf = gdf.to_crs("EPSG:4326")
                
                data = json.loads(gdf.to_json())

        elif filename.endswith(".csv"): # CSV
            content = await file.read()
            text = content.decode("utf-8")
            f_io = io.StringIO(text)
            reader = csv.DictReader(f_io)
            
            # Find lat/lon columns (case-insensitive)
            fieldnames = reader.fieldnames or []
            lat_key = next((h for h in fieldnames if h.lower() in ['latitude', 'lat']), None)
            lon_key = next((h for h in fieldnames if h.lower() in ['longitude', 'lon', 'lng']), None)
            
            if not lat_key or not lon_key:
                raise HTTPException(status_code=400, detail="CSV file must contain 'latitude' and 'longitude' columns.")
            
            features = []
            for row in reader:
                try:
                    lat = float(row[lat_key])
                    lon = float(row[lon_key])
                    # Properties are all columns except lat/lon
                    props = {k: v for k, v in row.items() if k not in [lat_key, lon_key]}
                    features.append({
                        "type": "Feature",
                        "id": str(uuid.uuid4()),
                        "geometry": {"type": "Point", "coordinates": [lon, lat]},
                        "properties": props
                    })
                except ValueError:
                    continue # Skip rows with invalid coords
            data = {"type": "FeatureCollection", "features": features}

        elif filename.endswith((".xlsx", ".xls")): # Excel
            if not pd:
                raise HTTPException(status_code=500, detail="Pandas not installed on server")
            
            content = await file.read()
            df = pd.read_excel(io.BytesIO(content))
            
            # Find lat/lon columns
            cols = df.columns
            lat_key = next((c for c in cols if str(c).lower() in ['latitude', 'lat']), None)
            lon_key = next((c for c in cols if str(c).lower() in ['longitude', 'lon', 'lng']), None)
            
            if not lat_key or not lon_key:
                raise HTTPException(status_code=400, detail="Excel file must contain 'latitude' and 'longitude' columns.")
            
            features = []
            for _, row in df.iterrows():
                try:
                    lat = float(row[lat_key])
                    lon = float(row[lon_key])
                    props = row.drop([lat_key, lon_key]).to_dict()
                    # Handle NaN values for JSON compatibility
                    props = {k: (v if pd.notna(v) else None) for k, v in props.items()}
                    features.append({
                        "type": "Feature",
                        "id": str(uuid.uuid4()),
                        "geometry": {"type": "Point", "coordinates": [lon, lat]},
                        "properties": props
                    })
                except ValueError:
                    continue
            data = {"type": "FeatureCollection", "features": features}

        else: # GeoJSON
            content = await file.read()
            data = json.loads(content)
        
        # Basic validation to ensure it is GeoJSON
        if "features" not in data:
            raise HTTPException(status_code=400, detail="Invalid GeoJSON")
            
        # Assign IDs if missing to allow editing later
        for feature in data["features"]:
            if "id" not in feature:
                feature["id"] = str(uuid.uuid4())
                
        # Replace current DB with uploaded data
        db["features"] = data["features"]
        return {"message": "File uploaded successfully", "count": len(db["features"])}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.put("/api/features/{feature_id}")
async def update_feature(feature_id: str, update: AttributeUpdate):
    """Update attributes of a specific feature."""
    for feature in db["features"]:
        # ID might be int or string in GeoJSON, normalize comparison
        if str(feature.get("id")) == feature_id:
            # Merge existing properties with new ones
            feature["properties"].update(update.properties)
            return {"message": "Updated", "feature": feature}
    
    raise HTTPException(status_code=404, detail="Feature not found")

@app.delete("/api/features/{feature_id}")
async def delete_feature(feature_id: str):
    """Delete a specific feature."""
    for i, feature in enumerate(db["features"]):
        if str(feature.get("id")) == feature_id:
            db["features"].pop(i)
            return {"message": "Deleted"}
    raise HTTPException(status_code=404, detail="Feature not found")

@app.delete("/api/features")
async def clear_features():
    """Clear all features."""
    db["features"] = []
    return {"message": "All features cleared"}

@app.post("/api/features/point")
async def add_point(point: NewPoint):
    """Add a new point feature."""
    new_feature = {
        "type": "Feature",
        "id": str(uuid.uuid4()),
        "geometry": {
            "type": "Point",
            "coordinates": [point.lng, point.lat]
        },
        "properties": point.properties
    }
    # Add default name if missing
    if "name" not in new_feature["properties"]:
        new_feature["properties"]["name"] = "New Point"
        
    db["features"].append(new_feature)
    return new_feature

@app.get("/api/download")
async def download_features():
    """Download current state as a file."""
    return JSONResponse(
        content=db,
        headers={"Content-Disposition": "attachment; filename=data.geojson"}
    )

@app.get("/api/export/csv")
async def export_csv():
    """Export features to CSV for Excel."""
    output = io.StringIO()
    writer = csv.writer(output)
    
    # Collect all unique property keys
    keys = set()
    for f in db["features"]:
        if "properties" in f:
            keys.update(f["properties"].keys())
    
    header = ["longitude", "latitude"] + sorted(list(keys))
    writer.writerow(header)
    
    for f in db["features"]:
        # Calculate Lat/Lon
        geom = f.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        lon, lat = "", ""
        
        if gtype == "Point" and coords:
            lon, lat = coords[0], coords[1]
        elif gtype == "Polygon" and coords:
            # Simple centroid of the outer ring
            try:
                ring = coords[0]
                lon = sum(p[0] for p in ring) / len(ring)
                lat = sum(p[1] for p in ring) / len(ring)
            except:
                pass

        row = [lon, lat]
        props = f.get("properties", {})
        for k in header[2:]: # Skip lon, lat
            row.append(props.get(k, ""))
        writer.writerow(row)
    
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=attributes.csv"}
    )

# Serve the static frontend files
# Mount the static directory relative to this file (backend/main.py -> ../static)
static_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "static")
app.mount("/", StaticFiles(directory=static_dir, html=True), name="static")
