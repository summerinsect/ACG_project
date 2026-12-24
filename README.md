# SnowLoop

基于 **Three.js + Vite** 从零构建的 3D 雪夜微缩风格时间循环解谜游戏（*Advanced Computer Graphics 2026 — Topic 2: Interactive Game*）。

## 在线试玩

推荐使用桌面端现代浏览器（支持键鼠与手柄）：

- **Cloudflare Pages**：https://acg-project.pages.dev/


## 玩法说明

游戏共包含 **9 个递进式关卡**，核心机制为**时间循环与分身协作**：

1. **录制行动**：每回合开始后，控制当前雪人移动、踩踏压力板或拾取钥匙，系统会逐帧记录行动轨迹。
2. **时间回溯与分身重演**：回合结束或主动回溯后，过去回合的雪人会化为**冰蓝色边缘光分身**，在后续回合中自动重演之前的全部操作。
3. **协作通关**：在有限回合与倒计时内，与过去的分身配合：
   - 踩住彩色压力板可打开同色门（离开即关闭）；
   - 拾取钥匙可永久开启一扇金色钥匙门（无法拾取已被分身预定的钥匙）；
   - 抵达终点星星即可过关，通关进度自动保存至本地浏览器。

## 操作指南（支持键鼠与手柄无缝切换）

游玩过程中移动鼠标/按键盘或推动手柄摇杆/按键时，系统会自动切换输入模式并实时同步界面按键提示，无需手动设置。

| 功能 | 键盘 + 鼠标 | 手柄（Xbox / 通用标准布局） |
| :--- | :--- | :--- |
| 移动角色 | `W` `A` `S` `D` | 左摇杆 / 十字键 |
| 转动视角 | 鼠标移动（点击画面锁定指针） | 右摇杆 |
| 镜头缩放 | 鼠标滚轮 | `LB`（拉远） / `RB`（拉近） |
| 开始本回合 / 拾取钥匙 / 开门 | `Space` | `A` |
| 提前结束本回合 | `E` | `X` |
| 重试本回合 / 撤销上一回合 | `R` | `B` |
| 暂停 / 返回 | `Esc` | `Start` |

## 本地运行与构建

环境要求：Node.js 18+（CI 使用 Node.js 22）。

```bash
git clone https://github.com/summerinsect/ACG_project.git
cd ACG_project
npm ci
npm run dev
```

生产构建与本地预览：

```bash
npm run build
npm run preview
```

## 项目结构

```text
src/
├── Game.js               # 主循环、渲染管线调度与场景组装
├── LevelManager.js       # 关卡加载、回合录放状态机与机关交互
├── Levels/               # 9 个正式关卡的数据配置
├── Player.js / Agent.js  # 当前玩家与时间循环分身回放实体
├── Platform.js / Road.js # 3×3 平台与连桥结构及可行走区域约束
├── PressurePlate.js      # 彩色压力板及其状态动画
├── Door.js / Key.js      # 压力板门、金色钥匙门与自适应开门
├── EndPointSign.js       # 终点星星与通关庆祝触发
├── MaterialEnhancer.js   # 自定义着色器增强（蓬松积雪、木纹、分身菲涅尔）
├── VisualEffects.js      # 双路径景深、融合回溯动态模糊、GPU 飘雪与通关粒子
├── FollowCamera.js       # 球坐标跟拍、俯角拉远、帧率无关阻尼与防晕碰撞震屏
├── InputHandler.js       # 键鼠与手柄统一轮询、摇杆死区与自动切换
├── Controls.js           # 统一动作键位与双端提示文案映射
├── AudioManager.js       # 空间距离衰减、低通滤波、算法混响与 BGM 无缝循环
├── SfxLibrary.js         # 纯 Web Audio 程序化 C 大调管弦乐音色合成
├── AssetsManager.js      # GLB/纹理异步加载与进度统计
├── ProgressManager.js    # localStorage 关卡进度存档与全解锁支持
└── UI.js / UI.css        # 加载页、主菜单、选关、设置、HUD 与暂停/结算界面
```
