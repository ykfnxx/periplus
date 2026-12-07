FROM python:3.12-slim
WORKDIR /srv
# The LAN host can build from pre-fetched wheels when PyPI is unreachable.
RUN --mount=type=bind,source=.,target=/build \
    if [ -d /build/wheels ]; then pip install --no-cache-dir --no-index --find-links=/build/wheels flights==0.11.1; \
    else pip install --no-cache-dir flights==0.11.1; fi
COPY server.py .
USER 65534:65534
EXPOSE 8000
CMD ["python", "server.py"]
