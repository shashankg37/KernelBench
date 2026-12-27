"""Serve the AGNES frontend and Layer B API from the same loopback origin.

Run: python -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175
"""
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import RedirectResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from .api import app as api

app = FastAPI(title="AGNES workspace")
root = Path(__file__).resolve().parents[1]
app.mount("/layer-b", api)
app.mount("/agnes", StaticFiles(directory=root / "agnes", html=True), name="agnes")

# Serve only the shared public assets the standalone workspace references.
# Do not mount the repository root, which includes source and local databases.
@app.get('/kernelbench-logo.svg')
def brand():
    return FileResponse(root / 'kernelbench-logo.svg')

@app.get('/sign-in/mark.svg')
def brand_mark():
    return FileResponse(root / 'sign-in' / 'mark.svg')

@app.get('/_astro/inter-latin-variable.Dx4kXJAl.woff2')
def interface_font():
    return FileResponse(root / '_astro' / 'inter-latin-variable.Dx4kXJAl.woff2', media_type='font/woff2')

@app.get("/")
def home():
    return RedirectResponse("/agnes/")

@app.get('/workbench/')
def workbench():
    return RedirectResponse('http://127.0.0.1:4174/workbench/')
