FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
RUN git config --global user.email "sandbox@resolveai.local" && git config --global user.name "ResolveAI Sandbox"
RUN pip install --no-cache-dir -U pip
COPY pyproject.toml .
RUN pip install --no-cache-dir .
COPY . .
RUN pip install --no-cache-dir ".[test]"
EXPOSE 8001
CMD ["sh", "-c", "python seed_sandbox.py && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001}"]
