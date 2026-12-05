# 燃气灶火焰形态仿真与检测系统（Gas Flame Lab）

面向燃气灶新炉头研发的浏览器内仿真与试验管理系统：**TypeScript + WebGPU/WGSL 体渲染**火焰，
按燃烧工程模型推导工况（蓝焰 / 黄焰 / 离焰 / 回火），计算锅底热流分布与热效率，
支持与试验室实拍照片叠加比对，全部试验参数与结果存入 **IndexedDB** 并可出对比报告。

> 核心承诺（已通过脚本与浏览器自动化验证）：
> - **工况判断与参数严格一致**：判定是参数的显式纯函数，所有阈值与推导量在「火焰仿真」页逐项可见；
>   一键场景（黄焰/离焰/回火/侧风）在真实浏览器中点击后，HUD 判定与预期一致。
> - **同一参数仿真两次完全一样**：物理引擎无随机、无时钟、无 DOM 依赖，输入→FNV-1a 指纹；
>   仿真页「复现校验」按钮连续评估两次并比对指纹，校准矩阵 `npm run calib` 全部通过。
> - **体渲染守住 30fps**：WGSL 光线步进 + 自适应分辨率/步进（帧率低于 28fps 自动降级，余量恢复）；
>   在 Chrome（NVIDIA Ampere）实测 WebGPU 路径 **60fps**；无 WebGPU 时自动回退 Canvas2D 渲染，功能不缺失。

## 快速开始

```bash
npm install        # 安装依赖（vite / typescript / @webgpu/types）
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # 类型检查 + 生产构建到 dist/
npm run preview    # 预览生产构建 http://127.0.0.1:4173
npm run calib      # Node 下运行物理校准矩阵（3 炉头 × 2 气源 + 场景 + α 扫描 + 确定性）
node scripts/smoke.mjs        # 可选：CDP 浏览器冒烟（需本机 Chrome，先 npm run preview）
node scripts/wgpu-check.mjs   # 可选：直接编译 WGSL 并渲染一帧验证 WebGPU
```

推荐使用 **Chrome / Edge 113+**（支持 WebGPU）。首次打开会自动生成 19 组种子试验数据
（3 种炉头 × 2 种气源的 6 组基线 + 黄焰/离焰/回火/侧风/火孔探索对照），含 19 张程序化
「实测照片」（与仿真同源投影 + 相机颗粒/暗角/比例尺），存入 IndexedDB。

## 七个页面（哈希路由）

| 路由 | 页面 | 能力 |
|---|---|---|
| `#/burner` | 炉头 | B1 经典双环 / B2 猛火双环 / B3 宽幅薄火盖三种炉头；内外环节圆半径、火盖尺寸、内外环喷嘴孔径可调；实时俯视排布 SVG |
| `#/gas` | 气源 | 天然气 12T（36 MJ/m³, 2000 Pa）/ 液化气 20Y（90 MJ/m³, 2800 Pa）；热值、压力、密度、理论空气量、燃烧速度、淬熄直径、黄焰临界 α 均可录入；选用气源自动标定推荐喷嘴；一次空气系数 α 调节与实时判定 |
| `#/ports` | 火孔布置 | 内/外环切换；单排圆周 / 双排交错；孔径 φ0.6–3.0 mm、孔距 2.6–12 mm、倾角 0–40°；孔数由 `n≈2πR/p` 排布；派生总开孔面积、出口速度、工况指数；俯视 + 倾角示意 |
| `#/sim` | 火焰仿真 | WebGPU/WGSL 体渲染舞台（内焰锥/外焰包络/火孔纹理/3D 噪声湍流/风偏/离焰间隙/回火收缩）；FPS 与后端 HUD；5 个一键工况场景；风速/风向/α；工况判定审计（7 项检查）；内外环分项表；复现校验；保存记录 |
| `#/heat` | 锅底受热 | 80×80 热流场热图（环带核 + 孔向纹理 + 风不对称，归一化到分环到达功率）；径向剖面；峰值/平均热流；热效率与 59% 能效参考条；锅底半径/锅架高度调节；叠加层开关 |
| `#/compare` | 照片对比 | 种子照片库 + 上传实拍（存 Blob）；轮廓/掩码/火焰原色三种叠加；缩放/位移/不透明度/掩码灵敏度；火焰掩码 IoU 评分；粗搜+细搜自动对齐；评分回写试验记录 |
| `#/records` | 试验记录 | IndexedDB 试验库（参数快照 + 摘要 + 照片 Blob + 对比结果）；工况/炉头/气源/关键词筛选；多选最多 6 组生成对比报告（对比表 + 4 张柱状图）；导出 CSV / JSON；打印报告；载入参数回工作台（复算指纹比对）；删除；重建种子 |

## 物理模型（`src/core/physics.ts`，纯函数）

每个环（内/外）独立计算，输入为完整快照 `{ params, burner, gas }`：

1. **喷嘴流量**：孔口方程 `Q_g = Cd·A_noz·√(2P/ρ)`（Cd=0.62）→ 热功率 `P = Q_g·H`。
2. **火孔出口速度**：一次空气量 `Q_air1 = α·L0·Q_g`，混合气体积流除以火孔总开孔面积
   `A_port = n·πd²/4`（孔数/排布由 `layout.ts` 按半径与孔距生成）。
3. **火焰传播速度**：一次混合气当量比 `φ=1/α`，高斯曲线（峰值在 φ≈1.06，富燃侧衰减更快），
   并按孔径相对淬熄直径做淬熄修正。
4. **工况指数（显式阈值，UI 全可见）**：
   - 黄焰：`α < gas.yellowLambda`（NG 0.50 / LPG 0.62），黄焰指数在临界附近平滑过渡；
   - 回火：`flashIndex = sEff·KFlash / vExit ≥ 1`（KFlash=2.2，含管内速度剖面/锚定裕度）；
   - 离焰：`liftIndex = vExit / (sAnchor·KLift) ≥ 1`（KLift=26，锚定速度含火孔边缘与二次空气）。
   综合工况安全优先级：回火 > 离焰 > 黄焰 > 蓝焰；各标志独立收集（可同时出现）。
5. **火焰几何/颜色**：高度随功率 0.42 次方、黄焰拉长、离焰抬升间隙、回火收缩；
   内焰锥高度由锥角关系 `(d/2)·v/s` 估算；风偏角 `atan(K·vWind/vExit)`，焰尖位移沿风向向量；
   调色板在蓝/黄/离焰/回火四套 RGB 间按指数插值，同时传给 WGSL 与 Canvas2D（同源）。
6. **锅底热场**：锅平面冲击环半径 `Rimp = R + tan(θ)·h_pot`，风在锅高的偏移按 `(h/H)^1.4`；
   逐环解析环带高斯核 + 火孔角向纹理 + 风致下风侧增强，数值归一化使场积分等于
   `Σ P·燃烧完全度·捕获率`；捕获率含火焰可达率、外倾溢出、风损、离焰/回火损失。
   蓝焰基线热效率约 **61%**，黄焰约 47%，侧风约 50%，回火趋近个位数（与工程直觉一致）。
7. **确定性**：`evaluate` 不使用 `Math.random`/`Date`/DOM；指纹为规范化 JSON 的 FNV-1a。
   种子照片的颗粒使用固定种子 PRNG，保证可复现。

校准结果（`npm run calib`，Node 实跑）：6 组 3×2 基线全部蓝焰（功率 3.27–5.65 kW、η≈61%）；
黄焰/离焰/回火场景在 3 个炉头 × 2 气源组合上全部命中目标；α 扫描单调合理；两次评估指纹与热场逐值一致。

## 渲染与性能

- `src/render/wgsl.ts`：全屏三角形 + 正交侧视光线步进（220mm 行程、28/44/64 步三档）。
  每个采样对内外环求解析密度：外焰环形包络（半径随高度/倾角扩张、高斯截面、
  `cos(Nθ−t)` 火孔角纹理、3D 值噪声 FBM 湍流、时间闪烁、焰尖噪声破碎）+ 明亮内焰锥；
  风偏作为高度相关的环心位移；front-to-back 发射/吸收累积 + 曝光色调映射 + gamma，
  输出 premultiplied alpha，与下层 2D 炉头画布合成。
- `src/render/flameWebGPU.ts`：设备/管线/Uniform（128 float，含双环几何/形状/调色板/风/锅参数），
  着色器编译信息检查、device lost 处理、适配器重试。
- `src/render/stage.ts`：双层画布（2D 硬件层 + 火焰层）、rAF 时钟（可暂停）、FPS EMA 统计、
  自适应质量（<28fps 降 scale/步数，>55fps 缓慢恢复）、WebGPU 失败/丢失自动换 Canvas2D。
- `src/render/flame2d.ts`：Canvas2D 火焰画家（加法混合火焰舌、按孔索引哈希的确定性形态、
  深度排序），同时服务于回退渲染、种子照片生成、对比页掩码；投影约定与 WGSL 一致。
- `src/render/heatmap.ts`：inferno 色标热图、径向剖面、柱状图。

## 数据与存储

- IndexedDB 库 `gas-flame-lab`（v1）：`experiments`（keyPath id，索引 createdAt/regime/burnerId/gasId）、
  `photos`（Blob，索引 experimentId）、`meta`（种子版本）。
- 工作区当前编辑的炉头/气源/参数持久化在 `localStorage`（`gas-flame-lab-workspace-v1`）。
- 种子版本 `SEED_VERSION=3`；版本变化或在记录页「重建种子数据」会清空并重新生成。
- 导出：CSV（台账）、JSON（含完整参数快照的报告）、浏览器打印（专用打印样式只输出报告区）。

## 目录结构

```
src/
  core/        types · constants(默认数据/场景) · layout(火孔几何) · fingerprint
               physics(纯函数模型+热场) · summary · store(localStorage) · engine(状态桥)
               db(IndexedDB) · photoGen(种子照片) · seed(19 组试验)
  render/      wgsl.ts · flameWebGPU.ts · stage.ts · flame2d.ts · heatmap.ts
  ui/          dom.ts(组件) · widgets.ts · charts.ts · router.ts
  ui/pages/    Burner/Gas/Ports/Sim/Heat/Compare/Records 七个页面
  main.ts · styles.css
scripts/       calib.ts(校准矩阵) · smoke.mjs(CDP 冒烟) · wgpu-check.mjs(WGSL 直检)
```

## 验证记录（本次构建环境）

- `tsc --noEmit` 与 `vite build` 通过（产物约 111 KB JS / 28 KB CSS，gzip 43/6.6 KB）。
- `npm run calib`：✅ 6 基线全蓝、9 组场景命中、确定性一致。
- CDP 冒烟（Chrome 158 无头，遍历 7 路由 + 场景点击 + 复现按钮）：✅ 无控制台异常；
  7 页关键元素齐全；IndexedDB 19 记录/19 照片；热图亮采样 6.3 万；对比 IoU 正常出分；
  记录页 19 行 + 12 行报告表 + 4 图。
- WGSL 直检（Chrome + NVIDIA Ampere）：着色器 0 编译消息、管线创建成功、提交渲染成功；
  应用内 WebGPU 舞台实测 **60 fps**。

## 说明

物理模型为面向方案对比与教学的**工程估算模型**（经验标定常数集中在 `constants.ts` 的 `MODEL`），
不替代正规燃烧试验与校准；种子「实测照片」为同源程序化生成的演示数据，
接入真实相机照片后可在「照片对比」页上传并对齐评分。
