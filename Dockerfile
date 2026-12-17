# Container for the hosted demo (기준 영상 비교 모드, demo data reseeded on every start).
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 user
USER user
ENV PATH="/home/user/.local/bin:$PATH" PYTHONUNBUFFERED=1
WORKDIR /home/user/app

COPY --chown=user pyproject.toml README.md run.py ./
COPY --chown=user src ./src
COPY --chown=user data/pcb_demo ./data/pcb_demo
RUN pip install --no-cache-dir --user .

EXPOSE 7860
# Hosts such as Render pass the port in $PORT.
CMD python run.py --detector paired --host 0.0.0.0 --port "${PORT:-7860}"
