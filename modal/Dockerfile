FROM pytorch/pytorch:2.6.0-cuda12.4-cudnn9-devel

RUN python -m pip install --no-cache-dir triton==3.2.0

WORKDIR /opt/kernelbench
COPY backend/kernelbench/modal_entry.py /opt/kernelbench/modal_entry.py

ENV PYTHONUNBUFFERED=1
