FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir -U pip
COPY pyproject.toml .
RUN pip install --no-cache-dir .
COPY . .
RUN pip install --no-cache-dir ".[test]"
EXPOSE 8001
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]