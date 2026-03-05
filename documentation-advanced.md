# 🔹 PeerTube K8s Quick Commands (Compact)

## Namespaces
- Staging: peertube-staging
- Production: peertube-production

---

## 1️⃣ Pods & Deployments
kubectl get pods -n peertube-staging
kubectl get pods -n peertube-production
kubectl get deployments -n peertube-staging
kubectl get deployments -n peertube-production
kubectl scale deployment <deployment> --replicas=3 -n peertube-staging
kubectl scale deployment <deployment> --replicas=5 -n peertube-production
kubectl rollout status deployment/<deployment> -n peertube-staging
kubectl rollout status deployment/<deployment> -n peertube-production
kubectl rollout undo deployment/<deployment> -n peertube-staging

---

## 2️⃣ Logs (Quick Access)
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

---

## 3️⃣ Storage / PVC / PV
kubectl get pvc -n peertube-staging
kubectl get pvc -n peertube-production
kubectl get pv
kubectl describe pvc <pvc> -n peertube-staging
kubectl describe pvc <pvc> -n peertube-production
kubectl describe pv <pv>
kubectl get storageclass
kubectl describe storageclass <class>

---

## 4️⃣ Exec / Port Forward
kubectl exec -it <pod> -n peertube-staging -- /bin/bash
kubectl exec -it <pod> -n peertube-production -- /bin/sh
kubectl port-forward <pod> 9000:9000 -n peertube-staging
kubectl port-forward svc/<service> 8080:80 -n peertube-production

---

## 5️⃣ File Management
kubectl cp ./localfile <pod>:/app/file -n peertube-staging
kubectl cp <pod>:/app/file ./localfile -n peertube-production

---

## 6️⃣ Misc / Watch / Delete
kubectl get events -n peertube-staging --sort-by='.metadata.creationTimestamp'
kubectl get events -n peertube-production --sort-by='.metadata.creationTimestamp'
kubectl get pods -n peertube-staging -w
kubectl get pods -n peertube-production -w
kubectl delete pod --all -n peertube-staging
kubectl delete pod --all -n peertube-production
kubectl debug -it <pod> -n peertube-staging --image=busybox --target=<container>

---

# ✅ Tips:
- Use labels (`-l app=peertube`) to avoid changing pod names.
- Combine `-f`, `--tail`, `--timestamps` for real-time, context-rich logs.
- PVCs/PVs show storage used for videos/uploads.
