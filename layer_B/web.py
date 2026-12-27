"""Serve the AGNES workspace and Layer B API on one local origin."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from .api import app as layer_api

app = FastAPI(title="AGNES workspace", docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/layer-b", layer_api)
app.mount("/agnes", StaticFiles(directory=Path(__file__).resolve().parents[1] / "agnes", html=True),
          name="agnes")


@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/agnes/")
