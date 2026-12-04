# CSI303 URL Shortener & Link Analytics Microservice Platform

Microservice architecture project for **CSI303: Microservice Architecture**, covering DOM/BOM JavaScript, Node.js + Express, MongoDB native driver connection pooling, layered Dockerfiles, API Gateway patterns, and Kubernetes/Minikube orchestration.

## Architecture

```text
frontend (Static HTML/CSS/JS + BOM)
   │
   ▼  HTTP (port 3000, x-api-key + rate limiting)
api-gateway/
   ├── /shorten, /links/*, /:code ──▶ link-service/ (port 3001, MongoDB pool maxPoolSize=20)
   │                                       │ async POST /track (non-blocking)
   └── /stats/*                    ──▶ analytics-service/ (port 3002, MongoDB aggregation)
                                           │
                                           ▼
                                       MongoDB (port 27017)
```

## Project Structure

- `api-gateway/` — Express API Gateway (`express-http-proxy`, `x-api-key` auth, rate limiting, `/health`)
- `link-service/` — Link CRUD & 302 redirect service using the native `mongodb` driver (`maxPoolSize: 20`)
- `analytics-service/` — Click tracking & MongoDB `$facet` aggregation for Browser/OS/Device/Daily click stats
- `frontend/` — Static dashboard using BOM APIs (`navigator.clipboard`, `window.setInterval`, `window.localStorage`, `window.screen`) with an SVG Daily Click Target Gauge Report and Distribution Pie Chart Report
- `k8s/` — Minikube-ready Kubernetes manifests (`configmap.yaml`, `secret.yaml`, `mongo-deployment.yaml`, `link-deployment.yaml`, `analytics-deployment.yaml`, `gateway-deployment.yaml`)
- `docker-compose.yml` — Multi-container local orchestration

## Quick Start (Local Docker Compose)

```powershell
docker compose up --build
```

Then open `frontend/index.html` in your browser (or serve `frontend/` with a static server). Default API key: `csi303-secret-key`.

## Minikube Deployment

```powershell
# Point Docker CLI to Minikube's Docker daemon (PowerShell)
minikube -p minikube docker-env --shell powershell | Invoke-Expression

# Build layered service images
docker build -t csi303/link-service:1.0 ./link-service
docker build -t csi303/analytics-service:1.0 ./analytics-service
docker build -t csi303/api-gateway:1.0 ./api-gateway

# Apply ConfigMap, Secret, Deployments, and Services
kubectl apply -f k8s/configmap.yaml
kubectl apply -f k8s/secret.yaml
kubectl apply -f k8s/mongo-deployment.yaml
kubectl apply -f k8s/analytics-deployment.yaml
kubectl apply -f k8s/link-deployment.yaml
kubectl apply -f k8s/gateway-deployment.yaml

# Verify pods and get Gateway URL
kubectl get pods
minikube service api-gateway-service --url
```

## Running Tests

```powershell
npm --prefix link-service test
npm --prefix analytics-service test
npm --prefix api-gateway test
```
