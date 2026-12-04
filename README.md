# 焰测实验室 · 燃气灶火焰形态仿真与检测系统

面向燃气灶新炉头研发的浏览器端仿真与试验管理系统：用 **TypeScript + WebGPU/WGSL 体积光线步进**渲染火焰，
用**确定性工程物理模型**把炉头/气源/火孔参数换算为火焰高度、颜色与工况（蓝焰 / 黄焰 / 离焰 / 回火 / 风偏），
用 **IndexedDB** 持久化炉头、气源、试验记录与实测/合成照片，并提供照片叠加对比与多组试验对比报告。

> 核心设计目标（对应验收关注点）：
> 1. **工况判断与参数严格一致**——判定全部走显式阈值规则，每条结论都带指标值/阈值/严重度，UI 可解释、报告可复核；
> 2. **同一参数仿真两次结果逐位一致**——核心引擎是纯函数，不使用 `Math.random()`/`Date` 参与计算，
>    所有视觉扰动由参数哈希派生；结果带 FNV 指纹，页面内有"两次一致性校验"；
> 3. **体渲染保持 30 帧**——WGSL 56 步光线步进 + 自适应分辨率（FPS<28 降采样、>55 回升），
>    无头 Edge + NVIDIA 适配器实测 60 FPS；无 WebGPU 时自动降级 Canvas2D 同参渲染。

---

## 快速开始

```bash
npm install
npm run dev        # 开发服务器 http://127.0.0.1:5186 （strictPort）
# 或生产构建后预览
npm run build      # tsc --noEmit + vite build，输出 dist/
npm run preview    # http://127.0.0.1:46028
```

- 推荐 **Chrome / Edge 113+**（支持 WebGPU）。`127.0.0.1`/`localhost` 是安全上下文，WebGPU 可用；
  若浏览器/环境不支持 WebGPU（或 WGSL 编译失败），仿真页自动切换 **Canvas2D 兼容渲染**，功能与判定不受影响，
  视口左上角标签会显示当前渲染器。
- 首次打开会自动向 IndexedDB 播种：**3 种炉头 × 2 种气源**目录、**10 组种子试验记录**
  （覆盖蓝/黄/离/回/风偏与小孔密排、大孔、槽孔变体），并为每条记录生成一张带试验室质感的**合成实测照片**。
  已有数据时不重复播种。

### 自检脚本

```bash
npm run verify          # Node + tsx 跑核心引擎验收：10 场景工况命中、360 组参数网格确定性、指纹稳定
node scripts/browser-smoke.mjs   # 需先在 46028 起 preview；Playwright 驱动系统 Edge 走查六个页面并截图
node scripts/shot-tune.mjs       # WebGPU 四种工况截图（scripts/shots/）
```

`browser-smoke.mjs` 通过 `playwright-core` 驱动本机 Edge（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），
启动参数需 `--enable-unsafe-webgpu`（本机实测加 `--use-angle=swiftshader` 反而会导致无适配器）。

---

## 六个页面（Hash 路由）

| 路由 | 页面 | 能力 |
| --- | --- | --- |
| `#/burners` | 炉头 | 3 种内置炉头（R100/R130/R160，均含内环+外环）；卡片俯视缩略图；编辑器维护名称/型号/外径/额定负荷/分气源喷嘴孔径，以及每环半径、孔数、孔径、孔型（圆孔/槽孔+槽长）、倾角、启用；新建/保存入 IndexedDB；设为当前炉头 |
| `#/gas` | 气源 | 天然气 12T 与液化石油气 20Y 种子；录入/编辑低热值、额定压力、密度、理论空气量、基准燃烧速度、黄焰临界 λ；新增自定义气源；派生华白数 W；切换种类给工程默认值 |
| `#/ports` | 火孔布置 | 选炉头/选环；孔数与孔距 `p=2πR/N` 双向联动；孔径、孔距、倾角（+外倾/−内倾）、孔型、槽长、启用实时编辑；俯视图实时重绘（孔/槽、分布圆、倾角箭头、外径尺寸）；修改即时写 IDB 并驱动仿真 |
| `#/sim` | 火焰仿真 | 工况旋钮：一次空气系数 λ1（0.30–1.00）、火力档位、风速/风向罗盘、环境温度；WebGPU 体积视口（拖拽旋转、滚轮缩放、自转、暂停、锅底轮廓、FPS/分辨率 HUD）；工况大徽章 + 五条判据 trace + 各环指标表；**两次一致性校验**；一键存入试验记录 |
| `#/heat` | 锅底受热 | 锅径 Φ180–360、锅高 20–120 与预设锅型；96×96 热流密度热图（turbo 色带、锅底圆盘、环标记、热点、风向箭头、色标）；径向/迎风/下风剖面曲线；到达功率、热效率与能效分级、最高/平均热流、热点偏移、均匀性 CV、各环沉积 |
| `#/records` | 试验记录 | 记录列表（条件徽章/标签/时间/参数摘要）；详情含完整参数快照、判据、迷你热图；**实测照片叠加对比**（上传照片或用合成照片；叠加/并排模式；水平垂直对齐、缩放、不透明度、6 种混合模式、仿真轮廓描边）；删除（二次确认）、把记录参数（含布置变体）还原为目录炉头/气源并跳转仿真；勾选 2+ 记录生成对比报告（对比表、效率/焰高柱状图、参数-工况一致性结论、导出 Markdown/JSON） |

---

## 物理与判定模型（`src/core/`）

这是一套**可解释的工程经验标定模型**（模型版本 `flame-lab-1.0`），不是 CFD；所有系数集中在
`physics.ts` / `heat.ts` / `THRESHOLDS`，可用 `scripts/verify.ts` 回归。

计算链（`simulate(input, burner, gas)` 纯函数）：

1. **喷嘴流量**：孔口方程 `Q_gas = Cd·A_nozzle·√(2ΔP/ρ)`（Cd=0.68），火力档位线性缩放；
   热负荷 `P = Q·CV`（kW）。内置炉头的 NG/LPG 喷嘴孔径按各自压力/密度与额定负荷标定，满档接近铭牌值。
2. **一次空气**：`Q_air1 = λ1·A_stoich·Q_gas`，混合气量 `Q_mix = Q_gas + Q_air1`。
3. **火孔出口速度**：`v = Q_mix / Σ(孔数·孔面积)`（同静压腔各环近似等速）；槽孔按 `宽×长` 计面积。
4. **燃烧速度**：一次混合气当量比 `φ=1/λ1≥1`（富燃），层流燃烧速度随富燃度按标定曲线衰减
   （`effectiveFlameSpeedCmS`），含温度修正。
5. **火焰高度**：本生锥角 `sin α = S_L/v` 得内锥高；外焰舌高
   `H = 20·d·√v·merge(p/d)`，其中孔距合并系数随 `p/d` 变化（密排合并成焰幕、稀排单舌分明）；
   再按黄焰（×1.32）、离焰（×1.22）、回火（×0.5）、风拉伸修正。
6. **工况判定**（`classify`，安全优先级 回火 > 离焰 > 黄焰 > 蓝焰，可同时带现象标记）：
   - 黄焰：`λ1 < 气源黄焰临界`（NG 0.60 / LPG 0.72），严重度随缺口与高负荷递增；
   - 离焰：`VR = v/S_L` 过高（阈值 24 / 满严重 42）或风速 >4.5 m/s 的吹脱贡献；
   - 回火：跨环最小 `VR < 7.5`（满严重 2.2），即燃烧速度追上出口气流；
   - 风偏：风速 ≥1.2 m/s 标记，焰尖位移 `δ = 风速·10.5·(H/120)`，方向由风向角给出。
7. **视觉参数** `FlameVisual`：外/内焰高、黄焰因子、离焰抬升 gap、回火回退深度、风偏向量、闪烁强度、燃烧品质——
   CPU 结果同时驱动 WGSL uniform 与 Canvas2D 绘制，保证"所见即所算"。
8. **锅底受热**（`heat.ts`）：各环火焰在锅面投影为归一化高斯环核
   （环半径含倾角外扩、中心随风弯曲 `t^1.7` 偏移、σ 随锅高/环径/孔径），加 10% 宽高斯燃气弥漫项（能量守恒）；
   按锅圆盘积分得到达功率；效率 = 到达比 × 换热系数 0.68 × 燃烧完全度（黄/离/回折减）
   × 风损 × 锅高匹配系数，分级参考 GB 30720（≥63% 一级 / ≥59% 二级 / ≥55% 三级）。

**确定性**：核心路径无随机源；渲染/照片中的舌形变异用 `hash11(舌序号+相位)`、`mulberry32(指纹种子)`，
时间只驱动动画相位。`stableStringify` 对键排序、数字舍入并剔除 `computedAt`，`fingerprint = FNV-1a(规范化请求)`。
验收中同一参数两次仿真 `stableEqual` 为真，且跨进程指纹恒定（如 R130+NG 基线始终 `188ccb47`）。

---

## 渲染架构（`src/render/`）

- `wgsl.ts`：`FLAME_WGSL` 全屏三角形 + 56 步光线步进。密度场按环构建：角向软舌形（频率=孔数）
  + 每舌哈希变异（高度/亮度/宽窄）+ 三层 FBM 域扭曲/密度调制 + 连续焰幕包络；
  外焰颜色按黄焰因子在蓝/橙间垂直门控混合（根部保蓝反应区），亮蓝白内焰锥，回火根部红橙辉光；
  风弯曲、离焰抬升、回火回退直接移动焰根。前向累积发射与透射率，输出预乘 alpha 透明画布。
- `webgpu-flame.ts`：适配器/设备/管线/UBO/BindGroup 封装；`packUniforms` 严格按 WGSL 结构体布局
  （8 个 vec4 头 + `ringA[4]`@float32 + `ringB[4]`@float48，共 64 float）；
  WGSL 编译信息有 error 或管线失败即返回 `null` 触发降级；`resize` 支持质量系数。
- `camera.ts`：轨道相机基向量 + 透视投影，Canvas2D 炉头场景与 WGSL 射线共用同一相机，严格对齐。
- `scene2d.ts`：`paintBurnerScene`（投影金属炉头/环脊/火孔/点火针/热电偶/可选锅底）与 `paintTopView`（俯视排布编辑器）。
- `flame2d.ts`：`paintFlameElevation`（正立面火焰，用于照片叠加、合成照片、报告）与
  `paintFlameViewport2D`（WebGPU 不可用时的同相机降级）；`photo-synth.ts` 生成带背景/标尺/OSD/颗粒/暗角的合成实测照片。
- `ui/sim-viewport.ts`：双画布叠加（下场景、上火焰）、rAF 循环、FPS EMA、自适应分辨率质量、
  指针轨道/滚轮/自转/暂停、ResizeObserver、资源销毁。

---

## 数据与持久化（`src/db/idb.ts` + `src/state.ts`）

IndexedDB 库 `gas-flame-lab` v1，四个对象仓：

- `burners`（keyPath `id`）、`gases`（`id`）：目录，编辑即写；
- `experiments`（`id`，索引 `createdAt`、`result.verdict.primary`）：`ExperimentRecord` 含完整 `SimResult`
  （输入回显、炉头/气源快照、各环结果、判据、视觉参数、受热网格），可离线复算与出报告；
- `photos`（`id`，索引 `recordId`）：照片 Blob（合成/上传），详情用 `URL.createObjectURL` 加载并在切换时 revoke。

会话工况与叠加对齐参数存 `localStorage`（`gfl-session-v1`）。全局 `store` 持有目录/记录缓存、
当前结果、相机与订阅；页面卸载返回清理函数（取消 rAF/Observer/定时器/渲染器）。

---

## 目录结构

```
src/
  core/        types.ts 领域类型 · rng.ts 哈希/确定性工具 · physics.ts 引擎+判定 · heat.ts 锅底受热
  data/        catalog.ts 3炉头2气源 · seed-records.ts 10场景 · seed-db.ts 首启播种
  db/          idb.ts IndexedDB 封装
  render/      wgsl.ts · webgpu-flame.ts · canvas-flame.ts · camera.ts · scene2d.ts · flame2d.ts · photo-synth.ts
  ui/          dom.ts 控件 · charts.ts 热图/剖面/柱状 · sim-viewport.ts · overlay-compare.ts · report.ts
  ui/pages/    burners · gas · ports · simulate · heat · records
  state.ts     全局状态仓库
  main.ts      外壳、导航、hash 路由、启动播种
  styles.css   深色仪器风主题（响应式）
scripts/       verify.ts 引擎验收 · browser-smoke.mjs 浏览器走查 · shot-tune/shot-sim/webgpu-probe/diag-boot
```

## 典型使用流程

1. 在**炉头**页选/建炉头（或直接用 R130）；在**气源**页确认天然气参数；
2. 到**火孔布置**拖孔数/孔距/孔径/倾角，俯视图即时反馈，参数自动保存；
3. 打开**火焰仿真**，拖 λ1/档位/风，观察 WebGPU 火焰与右侧工况判据；点"两次一致性校验"确认可复现；
4. 到**锅底受热**调锅径/锅高，看热图与效率；
5. 回到仿真页"存入试验记录"（或在记录页上传真实相机照片做叠加对齐）；
6. 在**试验记录**勾选多组（如基线 vs 黄焰 vs 离焰 vs 回火），生成对比报告并导出 Markdown/JSON。

> 说明：内置"实测照片"为按同一引擎结果程序化生成的测试数据（页面标注"合成实测照片"），
> 用于在没有相机/试验室时打通叠加对比流程；接入真实照片时通过"上传实测照片"存入 IndexedDB 即可。
