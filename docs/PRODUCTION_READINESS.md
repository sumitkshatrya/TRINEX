# DeskPilot AI — Production Readiness & SRE Deployment Guide

**Document Version:** 2.0.0  
**Status:** PRODUCTION READY  
**Lead Authors:** Site Reliability Engineer (SRE) & Cloud Infrastructure Architect  

---

## 1. Production Readiness Checklist

| Category | Item | Verification | Status |
| :--- | :--- | :--- | :---: |
| **Security** | OWASP HTTP security headers active | Verified in `security-headers.ts` | **PASS** |
| **Security** | Contract-first schema validation | Verified with Zod on all endpoints | **PASS** |
| **Security** | Electron IPC URL protocol whitelisting | Verified in `main.ts` (`^https?://`) | **PASS** |
| **Security** | Non-root container execution | `USER node` enforced in Dockerfile | **PASS** |
| **Reliability**| Non-blocking state persistence | 25ms debounced async atomic writer | **PASS** |
| **Reliability**| Graceful shutdown handlers | `SIGTERM`/`SIGINT` with `flushSync()` | **PASS** |
| **Reliability**| Zombie WebSocket cleanup | 30s ping-pong keepalive protocol | **PASS** |
| **Observability**| Correlation tracking (`X-Request-ID`) | Request telemetry middleware active | **PASS** |
| **Observability**| Latency metrics (`X-Response-Time`) | Response duration header active | **PASS** |
| **Observability**| Health, liveness, & readiness probes | Implemented in `routes/health.ts` | **PASS** |
| **Scalability** | High-concurrency socket configuration | `keepAliveTimeout=65s`, `backlog=2048` | **PASS** |
| **Scalability** | Sliding-window rate limiting | Whitelists health probes automatically | **PASS** |

---

## 2. Containerized Deployment

### Local / Staging Orchestration via Docker Compose
To build and start the full production cluster (API + Web Command Center):

```bash
# 1. Copy production environment file
cp .env.production.example .env

# 2. Build and launch services in detached mode
docker compose up -d --build

# 3. Check health status
docker compose ps
curl -i http://localhost:4000/api/v1/health/liveness
curl -i http://localhost:4000/api/v1/health/readiness
```

---

## 3. Kubernetes Deployment Architecture

For high-availability horizontal scaling across multiple pods:

```mermaid
graph TD
    Ingress["Kubernetes Ingress (TLS Termination / ALB)"] --> Service["ClusterIP Service: deskpilot-api-svc"]
    Service --> Pod1["DeskPilot API Pod 1"]
    Service --> Pod2["DeskPilot API Pod 2"]
    Service --> Pod3["DeskPilot API Pod 3"]
    HPA["Horizontal Pod Autoscaler (CPU > 70% / Memory > 80%)"] -.-> Pod1
    HPA -.-> Pod2
    HPA -.-> Pod3
    Pod1 --> PV["Shared PersistentVolume / StorageClass"]
    Pod2 --> PV
    Pod3 --> PV
```

### Kubernetes Pod Spec Example:
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: deskpilot-api
  labels:
    app: deskpilot-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: deskpilot-api
  template:
    metadata:
      labels:
        app: deskpilot-api
    spec:
      containers:
        - name: api
          image: ghcr.io/deskpilot/api:2.0.0
          ports:
            - containerPort: 4000
          resources:
            requests:
              cpu: "250m"
              memory: "512Mi"
            limits:
              cpu: "1000m"
              memory: "1536Mi"
          livenessProbe:
            httpGet:
              path: /api/v1/health/liveness
              port: 4000
            initialDelaySeconds: 10
            periodSeconds: 15
            timeoutSeconds: 5
          readinessProbe:
            httpGet:
              path: /api/v1/health/readiness
              port: 4000
            initialDelaySeconds: 5
            periodSeconds: 10
            timeoutSeconds: 3
          envFrom:
            - secretRef:
                name: deskpilot-secrets
            - configMapRef:
                name: deskpilot-config
```

---

## 4. Graceful Shutdown & Zero-Downtime Deployments

DeskPilot API implements enterprise lifecycle management:

```mermaid
sequenceDiagram
    participant K8s as Kubernetes / Docker Engine
    participant API as DeskPilot API Server
    participant State as Persistence Engine
    participant Clients as Active HTTP/WS Clients

    K8s->>API: Sends SIGTERM signal
    API->>API: Set shuttingDown = true
    Note over API: /health/readiness returns HTTP 503 (traffic drained)
    API->>State: flushSync() flushes pending writes to disk
    API->>Clients: Finish processing existing requests
    API->>API: server.close() terminates listener
    API-->>K8s: Process exits with code 0
```

---

## 5. Incident Response & Troubleshooting Runbooks

### Runbook A: Elevated P95 Latency (> 1,000ms)
1. Query `/api/v1/health` to inspect `memory.heapUsed` and `memory.rss`.
2. Check if a single agent tool execution is consuming CPU cycles synchronously.
3. Scale horizontal replicas from 2 to 4 pods via `kubectl scale deployment deskpilot-api --replicas=4`.

### Runbook B: High Rate of 429 Too Many Requests
1. Check `RateLimit-Remaining` and `Retry-After` headers.
2. If traffic is legitimate enterprise volume, adjust `RATE_LIMIT_MAX_REQUESTS` in environment configuration (e.g. increase from 3,000 to 10,000 req/min).

### Runbook C: Health Probe Failures
1. Inspect container logs for memory pressure or unhandled promise rejections.
2. Verify disk mount permissions on `/app/apps/api/data`.
3. Confirm that health probes are querying `/api/v1/health/liveness` which has zero external database dependencies.
