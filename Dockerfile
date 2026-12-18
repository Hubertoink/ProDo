FROM rust:1-bookworm AS build
WORKDIR /work
COPY providers providers
COPY server server
COPY ui/engine.js ui/engine.js
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/work/server/target cargo build --locked --release --jobs 4 --manifest-path server/Cargo.toml && cp server/target/release/prodo-server /work/bin
FROM debian:trixie-slim
LABEL org.opencontainers.image.source="https://github.com/Hubertoink/ProDo"
WORKDIR /opt/prodo
COPY --from=build /work/bin /usr/local/bin/prodo-server
COPY ui ui
COPY docs/QuickJS-LICENSE.txt /usr/local/share/doc/prodo/QuickJS-LICENSE.txt
COPY --chmod=755 deploy/start.sh /usr/local/bin/prodo-start
RUN command -v setpriv && sed -i 's/\r$//' /usr/local/bin/prodo-start && mkdir -p /data/files && chown -R 10001:10001 /data
ENV PRODO_BIND=0.0.0.0:8080 PRODO_FILES=/data/files
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/prodo-start"]
