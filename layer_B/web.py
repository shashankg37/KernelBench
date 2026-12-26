"""Serve the AGNES frontend and Layer B API from the same loopback origin.

Run: python -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175
"""
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from .api import app as api

app = FastAPI(title="AGNES workspace")
app.mount("/layer-b", api)
app.mount("/agnes", StaticFiles(directory=Path(__file__).resolve().parents[1] / "agnes", html=True), name="agnes")

@app.get("/")
def home():
    return RedirectResponse("/agnes/")
