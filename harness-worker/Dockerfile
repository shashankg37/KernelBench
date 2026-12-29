ARG BASE_IMAGE=877694040827.dkr.ecr.ap-south-1.amazonaws.com/kernelbench-harness:latest
FROM ${BASE_IMAGE}

USER root
WORKDIR /opt/kernelbench
COPY harness-worker/worker.mjs /opt/kernelbench/worker.mjs
COPY backend/kernelbench/harness-bundle.json /opt/kernelbench/harness-bundle.json
COPY .agh/plugins/optimization /opt/kernelbench/plugin

ENV KERNELBENCH_HARNESS_WORKER_PORT=8080 \
    KERNELBENCH_HARNESS_WORKSPACE=/workspace \
    AGNES_HARNESS_PROFILE=default
EXPOSE 8080
ENTRYPOINT ["node", "/opt/kernelbench/worker.mjs"]
