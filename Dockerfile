# The whole product in one image: the server and the web app that it gives out.
# Every base is pinned by digest; the tag beside it says what it is. CI builds, starts and scans the result.

FROM node:22.24.0-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS web
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM rust:1.100.1-slim-trixie@sha256:ad7ede69a91f2774ba938f9beeb7971568f056854f269b7be7b27cfb4d72062e AS server
WORKDIR /src
COPY backend ./
# The caches make the next build on this machine quick. They are not in the image, so the program is copied out.
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/src/target \
    cargo build --release --locked --bin mahalli && cp target/release/mahalli /mahalli

# No shell and no package manager: only the C library, certificates and a user without rights.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
COPY --from=server /mahalli /mahalli
COPY --from=web /src/dist /web
ENV WEB_DIR=/web
USER nonroot
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=60s --start-interval=1s CMD ["/mahalli", "health"]
ENTRYPOINT ["/mahalli"]
