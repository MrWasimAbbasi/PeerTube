# 📝 PeerTube Kubernetes Cheat Sheet

Namespaces:
- Staging: `peertube-staging`
- Production: `peertube-production`

---

## 1️⃣ Basic Commands

| Command | Description |
|---------|-------------|
| `kubectl cluster-info` | Show cluster info |
| `kubectl get nodes` | List all nodes |
| `kubectl get nodes -o wide` | List nodes with detailed info |
| `kubectl get namespaces` | List all namespaces |
| `kubectl get pods -n peertube-staging` | List pods in staging |
| `kubectl get pods -n peertube-production` | List pods in production |
| `kubectl describe pod <pod-name> -n peertube-staging` | Detailed info for a pod (staging) |
| `kubectl describe pod <pod-name> -n peertube-production` | Detailed info for a pod (production) |
| `kubectl get svc -n peertube-staging` | List services in staging |
| `kubectl get svc -n peertube-production` | List services in production |
| `kubectl get deployments -n peertube-staging` | List deployments in staging |
| `kubectl get deployments -n peertube-production` | List deployments in production |
| `kubectl get pods -n peertube-staging -l app=peertube` | List pods by label `app=peertube` (staging) |

---

## 2️⃣ Logs Commands

| Command | Description |
|---------|-------------|
| `kubectl logs <pod-name> -n peertube-staging` | Full logs of a pod in staging |
| `kubectl logs <pod-name> -n peertube-production` | Full logs of a pod in production |
| `kubectl logs <pod-name> -c peertube -n peertube-staging` | Logs for peertube container in pod (staging) |
| `kubectl logs <pod-name> -c peertube -n peertube-production` | Logs for peertube container in pod (production) |
| `kubectl logs -f <pod-name> -n peertube-staging` | Stream logs in real-time (staging) |
| `kubectl logs -f <pod-name> -n peertube-production` | Stream logs in real-time (production) |
| `kubectl logs -f <pod-name> -c peertube -n peertube-staging` | Stream logs for peertube container (staging) |
| `kubectl logs -f <pod-name> -c peertube -n peertube-production` | Stream logs for peertube container (production) |
| `kubectl logs -p <pod-name> -n peertube-staging` | Previous container logs (staging) |
| `kubectl logs -p <pod-name> -n peertube-production` | Previous container logs (production) |
| `kubectl logs <pod-name> -n peertube-staging --timestamps` | Logs with timestamps (staging) |
| `kubectl logs <pod-name> -n peertube-production --timestamps` | Logs with timestamps (production) |
| `kubectl logs <pod-name> -n peertube-staging --tail=50` | Last 50 lines (staging) |
| `kubectl logs <pod-name> -n peertube-production --tail=50` | Last 50 lines (production) |
| `kubectl logs -l app=peertube -n peertube-staging --all-containers=true --tail=100 -f` | Stream last 100 lines of all pods with label `app=peertube` (staging) |
| `kubectl logs -l app=peertube -n peertube-production --all-containers=true --tail=100 -f` | Stream last 100 lines of all pods with label `app=peertube` (production) |
| `kubectl logs -f -n peertube-production --all-containers=true --prefix --max-log-requests=20 -l app=peertube` | Advanced streaming logs with prefixes, max log requests (production) |

---

## 3️⃣ Storage & Persistent Volume Commands

| Command | Description |
|---------|-------------|
| `kubectl get pvc -n peertube-staging` | List PersistentVolumeClaims (staging) |
| `kubectl get pvc -n peertube-production` | List PersistentVolumeClaims (production) |
| `kubectl get pv` | List all PersistentVolumes |
| `kubectl describe pvc <pvc-name> -n peertube-staging` | Detailed info about a PVC (staging) |
| `kubectl describe pvc <pvc-name> -n peertube-production` | Detailed info about a PVC (production) |
| `kubectl describe pv <pv-name>` | Detailed info about a PV |
| `kubectl get storageclass` | List all storage classes |
| `kubectl describe storageclass <class-name>` | Details about a storage class |
| `kubectl delete pvc <pvc-name> -n peertube-staging` | Delete a PVC in staging |
| `kubectl delete pvc <pvc-name> -n peertube-production` | Delete a PVC in production |

---

## 4️⃣ Pod Management & Debugging

| Command | Description |
|---------|-------------|
| `kubectl exec -it <pod-name> -n peertube-staging -- /bin/bash` | Open shell in pod (staging) |
| `kubectl exec -it <pod-name> -n peertube-production -- /bin/sh` | Open shell in pod (production) |
| `kubectl port-forward <pod-name> 9000:9000 -n peertube-staging` | Forward local port 9000 to pod port 9000 (staging) |
| `kubectl port-forward svc/<service-name> 8080:80 -n peertube-production` | Forward local port 8080 to service port 80 (production) |
| `kubectl scale deployment <deployment-name> --replicas=3 -n peertube-staging` | Scale deployment to 3 replicas (staging) |
| `kubectl scale deployment <deployment-name> --replicas=5 -n peertube-production` | Scale deployment to 5 replicas (production) |
| `kubectl delete pod <pod-name> -n peertube-staging` | Delete pod (deployment will recreate) |
| `kubectl delete pod <pod-name> -n peertube-production` | Delete pod (deployment will recreate) |
| `kubectl rollout status deployment/<deployment-name> -n peertube-staging` | Check rollout status (staging) |
| `kubectl rollout status deployment/<deployment-name> -n peertube-production` | Check rollout status (production) |
| `kubectl rollout undo deployment/<deployment-name> -n peertube-staging` | Undo last rollout (staging) |
| `kubectl debug -it <pod-name> -n peertube-staging --image=busybox --target=<container>` | Debug pod with ephemeral container (staging) |

---

## 5️⃣ File Management

| Command | Description |
|---------|-------------|
| `kubectl cp ./localfile <pod-name>:/app/file -n peertube-staging` | Copy file from local to pod (staging) |
| `kubectl cp <pod-name>:/app/file ./localfile -n peertube-production` | Copy file from pod to local (production) |

---

## 6️⃣ Misc / Utility

| Command | Description |
|---------|-------------|
| `kubectl get events -n peertube-staging --sort-by='.metadata.creationTimestamp'` | Show events in staging sorted by time |
| `kubectl get events -n peertube-production --sort-by='.metadata.creationTimestamp'` | Show events in production sorted by time |
| `kubectl get pod <pod-name> -n peertube-staging -o yaml` | Get pod details in YAML (staging) |
| `kubectl get pod <pod-name> -n peertube-production -o yaml` | Get pod details in YAML (production) |
| `kubectl delete pod --all -n peertube-staging` | Delete all pods in staging namespace |
| `kubectl delete pod --all -n peertube-production` | Delete all pods in production namespace |
| `kubectl get pods -n peertube-staging -w` | Watch pod status in real-time (staging) |
| `kubectl get pods -n peertube-production -w` | Watch pod status in real-time (production) |

---

**Tips:**
- Replace `<pod-name>`, `<deployment-name>`, `<service-name>`, `<container>` with actual names.
- Use labels (`-l app=peertube`) to target pods without knowing exact pod names.
- Combine `-f`, `--tail`, `--timestamps` for advanced logs monitoring.
- PVCs and PVs give insight into **storage used by PeerTube pods**, especially for uploads/videos.
