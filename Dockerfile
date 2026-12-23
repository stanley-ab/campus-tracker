FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PLACEMENT_BIND_HOST=0.0.0.0 \
    PLACEMENT_DATA_DIR=/data

WORKDIR /app
RUN mkdir /data && chown 10001:10001 /data
COPY *.py *.js index.html style.css sample.csv ./

USER 10001:10001
EXPOSE 8000
CMD ["python", "app.py"]


FROM base AS pilot
USER root
RUN pip install --no-cache-dir waitress==3.0.2
USER 10001:10001
CMD ["python", "pilot_server.py"]

FROM base AS local
