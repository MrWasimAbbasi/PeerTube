# 📝 PeerTube Kubernetes Full & Compact Cheat Sheet

This file includes both a **detailed cheat sheet** and a **super-compact quick commands section** for PeerTube Kubernetes management in `peertube-staging` and `peertube-production` namespaces.

---

## 1️⃣ Full Detailed Commands

### Namespaces
- Staging: `peertube-staging`
- Production: `peertube-production`

### Pods & Deployments
```bash
kubectl get pods -n peertube-staging
kubectl get pods -n peertube-production
kubectl get deployments -n peertube-staging
kubectl get deployments -n peertube-production
kubectl scale deployment <deployment> --replicas=3 -n peertube-staging
kubectl scale deployment <deployment> --replicas=5 -n peertube-production
kubectl rollout status deployment/<deployment> -n peertube-staging
kubectl rollout status deployment/<deployment> -n peertube-production
kubectl rollout undo deployment/<deployment> -n peertube-staging
kubectl describe pod <pod-name> -n peertube-staging
kubectl describe pod <pod-name> -n peertube-production
kubectl rollout restart deployment peertube-runner-staging-peertube-runner -n peertube-staging
kubectl rollout restart deployment peertube-runner-production-peertube-runner -n peertube-production
kubectl rollout restart deployment/peertube-staging-peertube -n peertube-staging
kubectl rollout restart deployment/peertube-production-peertube -n peertube-production
```

### Logs
```bash
kubectl logs <pod> -n peertube-staging
kubectl logs <pod> -n peertube-production
kubectl logs -f <pod> -n peertube-staging
kubectl logs -f <pod> -n peertube-production
kubectl logs -f <pod> -c peertube -n peertube-staging
kubectl logs -f <pod> -c peertube -n peertube-production
kubectl logs -p <pod> -n peertube-staging --tail=100 --timestamps
kubectl logs -p <pod> -n peertube-production --tail=100 --timestamps
kubectl logs -l app=peertube -n peertube-staging --all-containers=true --tail=100 -f
kubectl logs -l app=peertube -n peertube-production --all-containers=true --tail=100 -f
kubectl logs -f -n peertube-production --all-containers=true --prefix --max-log-requests=20 -l app=peertube
kubectl logs -n peertube-staging -l app=peertube-runner-staging-runner -f --tail=50
```

### Storage / PVC / PV
```bash
kubectl get pvc -n peertube-staging
kubectl get pvc -n peertube-production
kubectl get pv
kubectl describe pvc <pvc> -n peertube-staging
kubectl describe pvc <pvc> -n peertube-production
kubectl describe pv <pv>
kubectl get storageclass
kubectl describe storageclass <class>
kubectl exec -it -n peertube-production deployment/peertube-production-peertube  -- df -h
```

### Exec / Port Forward
```bash
kubectl exec -it <pod> -n peertube-staging -- /bin/bash
kubectl exec -it <pod> -n peertube-production -- /bin/sh
kubectl port-forward <pod> 9000:9000 -n peertube-staging
kubectl port-forward svc/<service> 8080:80 -n peertube-production
```

### File Management
```bash
kubectl cp ./localfile <pod>:/app/file -n peertube-staging
kubectl cp <pod>:/app/file ./localfile -n peertube-production
```

### Misc / Watch / Delete
```bash
kubectl get events -n peertube-staging --sort-by='.metadata.creationTimestamp'
kubectl get events -n peertube-production --sort-by='.metadata.creationTimestamp'
kubectl get pods -n peertube-staging -w
kubectl get pods -n peertube-production -w
kubectl delete pod --all -n peertube-staging
kubectl delete pod --all -n peertube-production
kubectl debug -it <pod> -n peertube-staging --image=busybox --target=<container>
```

---

## 2️⃣ Super-Compact Quick Commands
```bash
# Pods & Deployments
kubectl get pods -n peertube-staging
kubectl get pods -n peertube-production
kubectl get deployments -n peertube-staging
kubectl get deployments -n peertube-production
kubectl scale deployment <deployment> --replicas=3 -n peertube-staging
kubectl scale deployment <deployment> --replicas=5 -n peertube-production
kubectl rollout status deployment/<deployment> -n peertube-staging
kubectl rollout status deployment/<deployment> -n peertube-production
kubectl rollout undo deployment/<deployment> -n peertube-staging

# Logs
kubectl logs <pod> -n peertube-staging
kubectl logs <pod> -n peertube-production
kubectl logs -f <pod> -n peertube-staging
kubectl logs -f <pod> -n peertube-production
kubectl logs -f <pod> -c peertube -n peertube-staging
kubectl logs -f <pod> -c peertube -n peertube-production
kubectl logs -p <pod> -n peertube-staging --tail=100 --timestamps
kubectl logs -p <pod> -n peertube-production --tail=100 --timestamps
kubectl logs -l app=peertube -n peertube-staging --all-containers=true --tail=100 -f
kubectl logs -l app=peertube -n peertube-production --all-containers=true --tail=100 -f
kubectl logs -f -n peertube-production --all-containers=true --prefix --max-log-requests=20 -l app=peertube
kubectl logs -f -n peertube-staging --all-containers=true --prefix --max-log-requests=20 -l app=peertube

# Storage
kubectl get pvc -n peertube-staging
kubectl get pvc -n peertube-production
kubectl get pv
kubectl describe pvc <pvc> -n peertube-staging
kubectl describe pvc <pvc> -n peertube-production
kubectl describe pv <pv>
kubectl get storageclass
kubectl describe storageclass <class>

# Exec / Port Forward
kubectl exec -it <pod> -n peertube-staging -- /bin/bash
kubectl exec -it <pod> -n peertube-production -- /bin/sh
kubectl port-forward <pod> 9000:9000 -n peertube-staging
kubectl port-forward svc/<service> 8080:80 -n peertube-production

# File Management
kubectl cp ./localfile <pod>:/app/file -n peertube-staging
kubectl cp <pod>:/app/file ./localfile -n peertube-production

# Misc
kubectl get events -n peertube-staging --sort-by='.metadata.creationTimestamp'
kubectl get events -n peertube-production --sort-by='.metadata.creationTimestamp'
kubectl get pods -n peertube-staging -w
kubectl get pods -n peertube-production -w
kubectl delete pod --all -n peertube-staging
kubectl delete pod --all -n peertube-production
kubectl debug -it <pod> -n peertube-staging --image=busybox --target=<container>
```

---

**Tips:**
- Replace `<pod>`, `<deployment>`, `<service>`, `<container>`, `<pvc>`, `<pv>` with actual names.
- Use labels `-l app=peertube` to avoid changing pod names.
- Combine `-f`, `--tail`, `--timestamps` for advanced logs monitoring.
- PVCs/PVs show storage used for PeerTube videos/uploads.
- Compact section is ideal for quick copy-paste in terminal.

