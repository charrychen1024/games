#!/usr/bin/env bash
# 南明 · 部署到自有服务器（规格 C5-2）：构建 → 验证 → rsync 上传 dist/
#
# 服务器地址与目录从环境变量读取，不写进仓库：
#   NM_DEPLOY_HOST   必填，如 deploy@nanming.example.com
#   NM_DEPLOY_PATH   必填，服务器上的站点目录，如 /var/www/nanming
#   NM_DEPLOY_PORT   可选，SSH 端口（默认 22）
#   NM_DEPLOY_PRUNE  可选，=1 时删除服务器上本版不再用到的旧资源（默认保留，正在玩的旧页面还能取到旧资源）
#   NM_SKIP_VERIFY   可选，=1 时跳过测试与 e2e（只构建）
#   NM_SKIP_BUILD    可选，=1 时直接上传现有 dist/
#   NM_DEPLOY_DRY_RUN 可选，=1 时只打印将要执行的上传命令
#   NM_E2E_PORT      可选，e2e 用的本地端口（默认 8261）
#
# 用法：NM_DEPLOY_HOST=deploy@example.com NM_DEPLOY_PATH=/var/www/nanming tools/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

: "${NM_DEPLOY_HOST:?请设置 NM_DEPLOY_HOST（如 deploy@example.com）}"
: "${NM_DEPLOY_PATH:?请设置 NM_DEPLOY_PATH（如 /var/www/nanming）}"
DEST="${NM_DEPLOY_HOST}:${NM_DEPLOY_PATH%/}"
SSH="ssh -p ${NM_DEPLOY_PORT:-22}"

run() { if [ "${NM_DEPLOY_DRY_RUN:-}" = 1 ]; then printf '%q ' "$@"; echo; else "$@"; fi; }

if [ "${NM_SKIP_BUILD:-}" != 1 ]; then
  echo "== 构建"
  npm run build
fi
if [ "${NM_SKIP_VERIFY:-}" != 1 ] && [ "${NM_SKIP_BUILD:-}" != 1 ]; then
  echo "== 验证"
  npm test
  NM_E2E_PORT="${NM_E2E_PORT:-8261}" npm run e2e
  # 平板与手机的验收也要在发布前自动跑（2026-12-06 代码审查 2.5：原先只有桌面 e2e 进关口）
  NM_TOUCH_PORT="${NM_TOUCH_PORT:-8262}" npm run e2e:touch
fi
[ -f dist/index.html ] && [ -f dist/sw.js ] || { echo "dist/ 不完整，先运行 npm run build" >&2; exit 1; }
if grep -q 'data-dev-entry' dist/index.html; then echo "dist/index.html 仍带开发跳转，拒绝上传" >&2; exit 1; fi

echo "== 上传到 ${DEST}"
# 先传带哈希的资源，再传入口页与 sw.js：任何时刻入口页引用的资源都已在服务器上
run rsync -rlz --checksum --chmod=D755,F644 -e "$SSH" dist/assets/ "${DEST}/assets/"
PRUNE=()
[ "${NM_DEPLOY_PRUNE:-}" = 1 ] && PRUNE=(--delete-after)
run rsync -rlz --checksum --chmod=D755,F644 -e "$SSH" ${PRUNE[@]+"${PRUNE[@]}"} dist/ "${DEST}/"
echo "== 完成：请用浏览器打开站点，确认 HTTPS 与缓存头（Docs/上线改造/部署说明.md）"
