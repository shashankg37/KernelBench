FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    KERNELBENCH_API_HOST=0.0.0.0 \
    KERNELBENCH_API_PORT=8765

WORKDIR /app
COPY pyproject.toml README.md ./
COPY backend/kernelbench ./backend/kernelbench
RUN pip install --no-cache-dir '.[modal]' \
    && useradd --create-home --uid 10001 appuser

USER 10001
EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8765/health', timeout=3)"
CMD ["uvicorn", "kernelbench.api:app", "--host", "0.0.0.0", "--port", "8765"]
