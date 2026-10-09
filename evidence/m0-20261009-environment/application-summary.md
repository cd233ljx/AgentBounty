# M0 应用环境验证

仅准备依赖、编译与检查，不代表 M1 链上闭环或 M2 本地钱包/存储/Relay 适配完成。

## 工具链与安装

- Node.js 22.23.2、npm 10.9.8；只在本项目命令中选择固定工具，不改宿主默认版本。
- Wrangler 4.73.0、Next.js 16.2.1、React 19.2.4、TypeScript 5.9.3；每个模块的精确直接依赖版本在 `node-dependencies.json`。
- 三个现有 package-lock.json 均保留原始字节，前后 SHA256 一致。
- 每个模块使用 `npm ci --ignore-scripts --no-audit --no-fund`。首次均出现 npm registry EIDLETIMEOUT，原始日志和退出码 1 保留。
- 以 `--maxsockets=5 --fetch-timeout=30000 --fetch-retries=2` 重试，同一锁文件全部安装成功（frontend 1273、plugin 262、relay 151 个包）。代理仅由单次 npm 命令传入 127.0.0.1:7890。
- 不启用生命周期脚本。sharp/unrs-resolver/Tailwind 原生包及可选网络原生模块可加载，esbuild 实际 transform、workerd 可执行程序验证通过，无需重建。

## 已执行检查

| 检查 | 结果 | 原始日志 |
|---|---|---|
| plugin npm run build | PASS | application-plugin-build.log |
| relay npm run typecheck | PASS | application-relay-typecheck.log |
| frontend tsc --noEmit --incremental false | PASS | application-frontend-typecheck-final.log |
| frontend npm run lint | PASS，0 error / 4 warning | application-frontend-lint-final.log |
| frontend scripts/with-env.sh npm run build | PASS，9静态页 | application-frontend-build.log |
| wrangler --version | PASS，4.73.0 | application-wrangler-version.log |
| 原生依赖验证 | PASS | application-native-modules.log |

详细命令、退出码、时间和实际结果在 application-results.json；初次构建及初次 lint 的失败也保留。所有原始日志未删改。

## 兼容修复

首次 frontend 构建已完成编译与 TypeScript，预渲染因缺少有效 Privy app ID 失败。现有配置允许在缺少 app ID 时只安装标准 Wagmi/Query provider；登录按钮禁用，创建任务与水龙头明确提示未配置。有 app ID 时保留原 Privy provider 和连接逻辑，不填假凭据。这只允许阅读与构建，不提供本地钱包适配。缺配置情况下，上游 useWallets 会输出 outside-provider warning，默认钱包列表为空。

`skill.md` 上游参考路由设为 force-dynamic，使其在明确请求时才读取远端，不在构建时请求作者仓库。

初次 lint 报出 3 个 error/5 个 warning。AgentPicker 使用 SSR 安全的客户端快照，并在 open 属性变化时重置搜索，替换 effect 中同步 setState；useRelay 提取稳定的钱包地址作为 callback 依赖并补全清理依赖，未禁用任何 lint 规则。

上述 7 个源码文件的精确补丁在 application-compatibility.patch。回滚先执行 `git apply --reverse --check evidence/m0-20261009-environment/application-compatibility.patch`，确认没有后来修改冲突后，再移除 `--check` 执行反向补丁。

最终构建直接执行项目 scripts/with-env.sh，未加载首次防止外部请求的临时网络 guard，没有 Privy fake ID。Google 字体本轮下载正常，仍是构建网络依赖；未增加字体文件或改视觉样式。

## 安全审计与边界

| 模块 | 总计 | critical | high | moderate | low |
|---|---:|---:|---:|---:|---:|
| frontend | 70 | 1 | 27 | 40 | 2 |
| plugin | 21 | 1 | 11 | 7 | 2 |
| relay | 11 | 0 | 5 | 5 | 1 |

npm audit exit 1 表示发现现有依赖告警；不能解释成未取得报告。frontend critical 包为 Next.js，报告涉及 Windows 托管、AVIF 图像优化、next/og 路径；plugin critical 包为 proxy-addr。原始 JSON 在 application-*-audit.log，具体可达性尚未安全验证，未自动升级全栈或修改锁文件。

上游仍含作者 API、Sepolia 地址、WDK/Pinata/x402/Sigil 等配置与依赖，M2 本地业务适配尚未完成。本轮未运行作者 E2E、钱包初始化、部署、浏览器交易或云 Worker。只有编译、类型、lint 和依赖工具检查取得上述 PASS。
