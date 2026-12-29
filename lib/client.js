/**
 * dsh-apple-hig —— 按 Apple 人机界面规范（HIG）校正 DSH 界面（客户端半边）
 *
 * 为什么是这个形态
 * ----------------
 * DSH 的界面类名是构建期哈希（如 `mP3x-q_bottomRow`），版本一变就失效；
 * 官方也没有给「重排界面」的 API。所以本插件只走两条被实测验证过的通道：
 *
 *   1. `theme.overrideTokens(source, tokens)` —— 设计 token 层。
 *      `validateOverrides` 不做白名单校验（只要求 light/dark 成对），因此
 *      任意 `--dsw-*` / `--dsh-*` 变量都能覆盖；按 source 叠层，卸载时由
 *      disposer 整层回收，属于「改完即回滚」的通道。
 *   2. 结构属性钩子 + 自注入样式表 —— 覆盖 token 表达不了的东西。
 *      宿主自己就在用这些属性做样式（证据见每条规则上的注释），不是我们编的：
 *      `[data-shell-bottom]`、`[data-shell-overlay]`、`[data-composer-card]`、
 *      `[data-conversation-tabs]`，以及每个 slot 渲染出的
 *      `<div data-slot="…">` 锚点（`ANCHOR_STYLE = { display: "contents" }`，
 *      所以锚点本身不产生盒子，样式必须打在它的父级或子级上）。
 *
 * 每一项都对应一条 HIG 结论或一条实测缺陷，逐项可关、默认只开「低风险且
 * 有客观判据」的那些（见 README 的「依据表」）。找不到结构时静默降级：
 * 最坏情况等于没装，不会抛错、不会改动节点。
 */

window.__ModuleLoader__.load({
  id: 'dsh-apple-hig',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const VERSION = '0.10.28'
    const PACKAGE_ID = 'dsh-apple-hig'
    const STORE_KEY = 'dsh-apple-hig:v1'
    /** token 层的 source 前缀：同一 source 重入会整层替换，卸载时由 disposer 回收。 */
    const SOURCE = 'apple-hig'
    const STYLE_ATTR = 'data-plugin-css'
    const SETTINGS_SLOT = 'settings.section'
    const SETTINGS_ID = 'apple-hig'
    const SETTINGS_LABEL = 'Apple 规范'

    // #region 字体族预设
    // ---------------------------------------------------------------------
    // DSH 默认字体族（`--dsh-font-family-text-default`）是 Apple-first 的栈，
    // 但在 Windows 上 `-apple-system` / `BlinkMacSystemFont` 不生效，实际落到
    // Segoe UI + 微软雅黑。两个预设的差别只在「先试谁」，都保留完整 CJK 回退。
    // 用户若在「设置 → 外观」里自己选过字体，`--dsh-font-family-text` 会先命中，
    // 本插件不去抢（只改 default 兜底值）。
    // ---------------------------------------------------------------------
    const FONT_DEFAULT =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif'
    const FONT_NATIVE =
      '"Segoe UI Variable Text", "Segoe UI", system-ui, "Microsoft YaHei UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif'
    const FONT_APPLE =
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif'

    const FONT_PRESETS = [
      { id: 'native', label: '平台原生（Windows）', hint: 'Segoe UI Variable Text 优先，最接近 SF 的本地替代' },
      { id: 'apple', label: 'Apple 栈', hint: 'SF Pro / -apple-system 优先，非 Apple 平台回退到系统字体' },
      { id: 'off', label: '不改字体', hint: '保持 DSH 自带的字体栈' },
    ]
    // #endregion

    // #region 偏好
    // ---------------------------------------------------------------------
    // 只落一个 localStorage 键；任何字段坏掉都退回默认值，绝不整体崩。
    // ---------------------------------------------------------------------
    const platformIsDarwin = () => {
      try {
        const el = document.documentElement
        return el.getAttribute('data-platform') === 'darwin' || /Mac/i.test(navigator.platform || '')
      } catch {
        return false
      }
    }

    const defaults = () => ({
      /** 焦点环：DSH 的 --dsw-focus-ring-color 是 transparent，键盘焦点不可见。 */
      focusRing: true,
      /** 浅色模式三级文字/说明文字对比度不足 4.5:1（实测 3.71 / 2.13）。 */
      textContrast: true,
      /** 品牌字体 Montserrat 带一档 Light，违反 HIG「避免 Light 及以下字重」。 */
      brandFont: true,
      /** 字体族预设：native / apple / off */
      fontPreset: platformIsDarwin() ? 'apple' : 'native',
      /** 底部状态栏降存在感（HIG：不要把关键信息放在窗口最底部）。 */
      statusBar: true,
      /** 跟随系统「减少动态效果」。 */
      reducedMotion: true,
      /** 连续圆角（squircle）：只有支持 corner-shape 的引擎才生效，默认关。 */
      squircle: false,

      // ---- L2：材质与形状层（v0.2.0 起默认开，这是「看得见」的那一档）----
      /**
       * 控件材质：把 composer 输入卡做成「浮在内容之上的一层」——
       * 半透明 + backdrop-filter + 抬升阴影 + 0.5px 描边，内容滚动时能透出。
       * 依据 HIG Layout「区分控件与内容：用材质把控件浮起来」。
       */
      material: true,
      /**
       * 圆角梯度：xs/sm/md/lg/xl/panel 由 4/8/12/16/20/28 调到 6/9/13/17/21/22。
       * 依据 HIG 连续圆角：小控件略圆、大面板收一点，避免「胶囊感」。
       */
      radius: true,
      /**
       * 间距节奏：对话流默认行距 6→10px、输入卡内间距 12→14px、侧栏内边距 12→14px。
       * 依据 HIG Layout「用负空间分组、给内容留呼吸」。
       */
      rhythm: true,

      // ---- L3：布局层（v0.3.0）----
      /**
       * 顶栏紧凑 + 视图标签分段控件：宿主的「标题行 + 标签行」堆到 ≈92px，
       * HIG 的 macOS toolbar 约 52pt、同级视图切换用 segmented control。
       */
      chrome: true,
      /**
       * 阅读宽度：正文与输入卡同宽对齐，单栏收紧到舒适行宽。
       * 依据 HIG Layout「内容与控件对齐」「单栏阅读宽度」。
       */
      measure: true,
      /**
       * 控件行统一（composer 芯片行）：同一行里「完全权限 / 古籍 / 记忆·智能 / 专家 /
       * 模型 / +」来自四个不同来源，各自 28px·24px·纯文字三套几何。统一盒型，保留状态色。
       */
      chips: true,
      /**
       * 侧栏：行高统一、时间戳从 10px 提到 11px、行内动作按钮命中区 16→24px、
       * 选中态与悬停分开、用量卡分隔线 1px→0.5px 并统一等宽数字。
       */
      sidebar: true,
      /**
       * 切换动画：侧栏收起/展开走 grid-template-columns 过渡；
       * 点侧栏里的会话换主区内容时，只改 [data-conversation-session] 属性值、
       * 不换节点，CSS 感知不到，所以那一下由 MutationObserver 补一个进场动画。
       */
      transition: true,
      /**
       * 会话树拖拽：只做「源行淡出 + 拖影阴影」的装饰。
       * 拖影、落点线、顺序提交全在宿主（dsh-client-ui-workspace bundle），我们一律不接管。
       */
      drag: true,
      /**
       * 拖拽浮卡（v0.10.1，默认关）：把宿主的位图拖影换成 1×1 透明图，
       * 由我们自己贴一张 fixed 卡片跟手。默认关——它要多接管一步 setDragImage
       * （在宿主之后覆盖），属于实验层；关掉即回到「宿主拖影 + 圆角阴影」的表现。
       */
      dragCard: false,
      /**
       * 设计模式开关的搬运（canvas-workbench 的 ● 设计模式 胶囊）。
       * 它注册在 conversation.input.dock，与「识图」所在的 .row 不是同一个
       * flex 容器，CSS 的 order 跨不过去；这里把它隐藏、在模型槽前放一个
       * 代理按钮，点击转调原按钮，开/关状态由轮询同步。
       */
      designChip: true,
      /**
       * 标签条去重：默认关闭。
       * 曾经默认开启，用来隐藏「同文案」的重复标签；但实测两个「上下文」分别是
       * dsh-context 的 context（order 20）与 billion-context 的 bili-context（order 30）——
       * 是两个插件各自合法的视图，按文案隐藏会把后者的入口整个吃掉。
       * 保留开关，只给「确实同一插件重复注册」的极端情况用。
       */
      /**
       * 电脑控制胶囊紧凑（dsh-windows-mcp 的 .dwmc-pill，注册在 conversation.input.left order 24）：
       * 原 28px 高 / padding 0 8 / gap 6 / 13px + 6px 独立圆点（开时带 3px 光晕）≈ 118px 宽。
       * 去掉独立圆点与显示器图标（状态改由按钮自身的底色 + 描边 + 文字色表达），压到
       * 26px 高 / padding 0 6 / 12px，文字「AI 控制电脑」原样保留。只出 CSS，不建 token 层。
       */
      dwmcChip: true,
      /**
       * 输入框收展动画（v0.10.26）：输入/换行/自动折行/粘贴/删除让编辑区自然高度
       * 变化时，只给外框高度做缓动（长高 200ms / 压缩 160ms，Apple 的减速曲线），
       * 卡底、左侧控件行与右侧环/麦/发送不动；首次加载/窗口缩放/附件增减不触发。
       */
      inputMotion: true,
      /**
       * 思考流逐字动画（v0.10.27）：模型「深度思考」正在输出时（data-variant=think,
       * data-state=running），新出现的字从下方轻微上移 + 淡入 + 去模糊，像一个个
       * 流出来；已出现过的字不动。用重影层实现：原 DOM 不拆不改，React 继续更新。
       */
      thinkingMotion: true,
    })

    let prefs = defaults()
    const listeners = new Set()

    function sanitize(raw) {
      const base = defaults()
      if (!raw || typeof raw !== 'object') return base
      const out = { ...base }
      for (const key of [
        'focusRing',
        'textContrast',
        'brandFont',
        'statusBar',
        'reducedMotion',
        'squircle',
        'material',
        'radius',
        'rhythm',
        'chrome',
        'measure',
        'chips',
        'sidebar',
        'transition',
        'drag',
        'dragCard',
        'designChip',
        'dwmcChip',
        'inputMotion',
        'thinkingMotion',
      ]) {
        if (typeof raw[key] === 'boolean') out[key] = raw[key]
      }
      if (FONT_PRESETS.some((p) => p.id === raw.fontPreset)) out.fontPreset = raw.fontPreset
      return out
    }

    function load() {
      try {
        const text = localStorage.getItem(STORE_KEY)
        return sanitize(text ? JSON.parse(text) : null)
      } catch {
        return defaults()
      }
    }

    function save(next) {
      prefs = next
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next))
      } catch {
        /* 存不进去也不影响本次会话 */
      }
      for (const fn of listeners) {
        try {
          fn(next)
        } catch (error) {
          log('listener 失败', error)
        }
      }
      applyPrefs()
    }

    function patch(next) {
      save(sanitize({ ...prefs, ...next }))
    }

    function usePrefs() {
      const [, bump] = useState(0)
      useEffect(() => {
        const fn = () => bump((v) => v + 1)
        listeners.add(fn)
        return () => listeners.delete(fn)
      }, [])
      return prefs
    }
    // #endregion

    // #region 日志
    const log = (...args) => {
      try {
        if (localStorage.getItem(PACKAGE_ID + ':debug') === '1') console.log('[' + PACKAGE_ID + ']', ...args)
      } catch {
        /* ignore */
      }
    }
    const warn = (...args) => {
      try {
        console.warn('[' + PACKAGE_ID + ']', ...args)
      } catch {
        /* ignore */
      }
    }
    // #endregion

    // #region token 覆盖
    // ---------------------------------------------------------------------
    // 每项一组 token = 一个独立的 source 层。关一项就只回收那一层，
    // 不会把别项的覆盖一起带走（overrideTokens 的 disposer 只回收自己那层）。
    //
    // 被改的每一项都必须成对给 light/dark；「另一档保持不变」时显式写回原值，
    // 而不是省略 —— 省略会被 validateOverrides 判成形状不合法（裸字符串直接 throw）。
    // ---------------------------------------------------------------------
    const BRAND_FALLBACK = 'var(--dsh-font-family-text-default)'
    const FOCUS_COLOR = 'var(--dsw-alias-state-business-primary)'

    function tokenGroups(p) {
      const groups = []

      if (p.focusRing) {
        groups.push([
          'focus-ring',
          {
            // 基座 CSS：outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color)
            // 而 --dsw-focus-ring-color 被定义成 transparent，导致 5 处 fallback 永不生效。
            '--dsw-focus-ring-color': { light: FOCUS_COLOR, dark: FOCUS_COLOR },
            // 2px → 3px：Apple 的焦点环是「看得见但不刺眼」的一圈，宽度跟着加一档。
            '--dsw-focus-ring-width': { light: '3px', dark: '3px' },
          },
        ])
      }

      if (p.textContrast) {
        groups.push([
          'text-contrast',
          {
            // 浅色：#81858c 3.71:1、#adb2b8 2.13:1（对 #fff），均低于 WCAG 正文 4.5:1。
            // 换成 #696e76 (5.13) / #6d727a (4.84)，并保持「tertiary 比 caption 更深」的原层级。
            // 深色档本来就达标（8.54 / 4.92），原样写回。
            '--dsw-alias-label-tertiary': {
              light: '#696e76',
              dark: 'var(--dsw-static-neutral-bluish-400)',
            },
            '--dsw-alias-label-caption': {
              light: '#6d727a',
              dark: 'var(--dsw-static-neutral-bluish-600)',
            },
          },
        ])
      }

      if (p.brandFont) {
        groups.push([
          'brand-font',
          {
            // 原值 "Montserrat", var(--dsh-font-family-text-default)，
            // 带 regular/medium/light 三档 woff2。去掉 Montserrat：
            // 少一个字体族（HIG: minimize the number of typefaces），
            // 同时消除 Light 字重的使用面（HIG: avoid light font weights）。
            '--dsw-font-family-brand': { light: BRAND_FALLBACK, dark: BRAND_FALLBACK },
          },
        ])
      }

      // ---- L2 圆角梯度 ----
      // 原值：xs 4 / sm 8 / md 12 / lg 16 / xl 20 / panel 28（parse3.mjs 实测）。
      // 这一层是「全应用可见」的：按钮、菜单行、标签、输入卡片、弹层都读这几个 token。
      // 只调尺寸，不动颜色，所以 light/dark 同值（token 仍须成对给，形状校验如此）。
      if (p.radius) {
        const R = {
          '--dsw-radius-xs': '6px',
          '--dsw-radius-sm': '9px',
          '--dsw-radius-md': '13px',
          '--dsw-radius-lg': '17px',
          '--dsw-radius-xl': '21px',
          '--dsw-radius-panel': '22px',
        }
        const paired = {}
        for (const [name, value] of Object.entries(R)) paired[name] = { light: value, dark: value }
        groups.push(['radius', paired])
      }

      // ---- 顶栏分段控件的「选中块」底色 ----
      // 宿主把轨道写成 bg-module-platform、选中块写成 bg-layer-3。深色主题下这两个
      // 令牌同值（都是 bluish-800 #353638），于是选中块与轨道**完全同色**，只剩一圈
      // 0.5px 描边——真机上看起来就是个空心框。这里按主题给一档真正的抬升：
      // 浅色用 layer-3（白，天然比灰轨道亮），深色用轨道色 + 8% 白。
      groups.push([
        'segmented-pill',
        {
          '--dsw-ahig-seg-pill': {
            light: 'var(--dsw-alias-bg-layer-3)',
            dark: 'color-mix(in srgb, var(--dsw-alias-bg-module-platform), #ffffff 8%)',
          },
        },
      ])

      // ---- L2 间距节奏（能安全改的那几个）----
      // 注意：--dsh-composer-stack-gap / --dsh-composer-dock-inset / --dsh-sidebar-inline-padding
      // 都是组件在「自己身上」声明的（如 .an3WzG_composerStack{--dsh-composer-stack-gap:6px}），
      // 祖先/根上的覆盖会被元素自身的声明压住 —— 改它们必须走 CSS 层（见 rhythm 那段），
      // 这里只放真正在 :root 层生效的变量。
      if (p.rhythm) {
        groups.push([
          'rhythm',
          {
            // 对话流默认行距：宿主根上是 6px，部分子项另写 12/16px 特例。
            // 抬默认值不写 !important，特例继续赢（见 CSS 里的注释）。
            '--dsh-chat-flow-gap': { light: '10px', dark: '10px' },
          },
        ])
      }

      // ---- L3 阅读宽度（token 层）----
      // 宿主原值：正文 min(calc(100% - 32px), 920px)、输入卡 min(calc(100% - 16px), 952px)。
      // 两者不同宽 → 正文与输入卡左右边缘对不齐（HIG Layout：内容与控件对齐）。
      // 正文 780px 一列，最窄留白 40px。
      // v0.10.19：输入卡上限放宽到 900px —— 右侧三个图标竖排成 48px 边栏后，
      // 多出来的 120px 让工具芯片与设计模式/识图/模型尽量保持在同一行（用户要求）。
      if (p.measure) {
        groups.push([
          'measure',
          {
            '--dsh-chat-content-width': {
              light: 'min(calc(100% - 40px), 780px)',
              dark: 'min(calc(100% - 40px), 780px)',
            },
            '--dsh-composer-card-max-width': {
              light: 'min(calc(100% - 40px), 900px)',
              dark: 'min(calc(100% - 40px), 900px)',
            },
          },
        ])
      }

      if (p.fontPreset === 'native') {
        groups.push([
          'font-native',
          { '--dsh-font-family-text-default': { light: FONT_NATIVE, dark: FONT_NATIVE } },
        ])
      } else if (p.fontPreset === 'apple') {
        groups.push([
          'font-apple',
          { '--dsh-font-family-text-default': { light: FONT_APPLE, dark: FONT_APPLE } },
        ])
      }

      return groups
    }

    function applyTokenLayers() {
      const disposers = rt.tokenDisposers
      for (const dispose of disposers.splice(0)) {
        try {
          dispose()
        } catch (error) {
          warn('回收 token 层失败', error)
        }
      }
      const theme = rt.theme
      if (!theme || typeof theme.overrideTokens !== 'function') {
        warn('theme.overrideTokens 不可用，token 层未应用（样式层仍生效）')
        return
      }
      const groups = tokenGroups(prefs)
      for (const [name, tokens] of groups) {
        try {
          disposers.push(theme.overrideTokens(SOURCE + '/' + name, tokens))
        } catch (error) {
          warn('覆盖 ' + name + ' 失败', error)
        }
      }
      rt.appliedLayers = groups.map(([name]) => name)
      log('token 层', rt.appliedLayers)
    }
    // #endregion

    // #region 样式表
    // ---------------------------------------------------------------------
    // 只做 token 表达不了的三件事，全部由 <html> 上的属性开关控制：
    //   data-ahig-statusbar / data-ahig-motion / data-ahig-squircle
    //   data-ahig-material / data-ahig-rhythm / data-ahig-chrome / data-ahig-measure
    //   data-ahig-chips
    // 关掉即等于该段规则不存在，不需要重注入。
    // ---------------------------------------------------------------------
    const CSS = [
      /* ==== 底部读数行（用户说的「状态栏」）====
       * 位置取证：宿主 layout 的 <div class="…bottomRow" data-shell-bottom>
       * 只渲染 shell.bottom 这一个槽，而 desktop profile 里没有任何插件注册
       * shell.bottom（全盘 grep 只有 layout 自己出现过这个字面量）——那一行是空的。
       * 屏幕最下面那条「3 轮 305 步 · 195 tok/s ｜费用明细｜41M tok · 缓存命中 99%｜
       * 本会话 ¥2.0956… ｜◔17%」实际是 [data-composer-dock]：
       * InputBar.module.css 的 .dock{justify-content:center;gap:12px;padding-top:4px}，
       * 里面装着 conversation.composer.dock 槽（dsh-cost-meter 的 .cm-btn.cm-stat-entry
       * 与 .cm-session-cost）+ 宿主自己的 ContextMeter。
       * 三个来源各写一套字号/颜色/盒型，所以统一成一套读数排版：
       * 12px / 20px 行高 / label-secondary / tabular-nums / 10px 间隔。
       */
      'html[data-ahig-statusbar="1"] [data-composer-dock]{',
      '  gap:10px;',
      '  padding:6px 2px 0;',
      '  font-size:12px;',
      '  line-height:20px;',
      '  color:var(--dsw-alias-label-secondary);',
      '  font-variant-numeric:tabular-nums;',
      '}',
      /* 宿主自己的统计药丸（StatsPills：字号是 13px-1px、颜色 label-tertiary、
       * padding 1px 8px、radius-sm）。只把字号与颜色拉到统一档，盒子不动。 */
      'html[data-ahig-statusbar="1"] [data-composer-dock] [data-composer-stat]{',
      '  font-size:12px;line-height:20px;',
      '}',
      'html[data-ahig-statusbar="1"] [data-composer-dock] [data-composer-stat] :is(button,span){',
      '  color:var(--dsw-alias-label-secondary);',
      '  font-size:12px;',
      '}',
      /* 「费用明细」原本是一颗有底色的灰药丸，与左边无底的统计文字不是一套语言。
       * 改成同一种幽灵按钮：无底、20px 高、radius-sm、hover 才出淡底。 */
      'html[data-ahig-statusbar="1"] [data-composer-dock] .cm-btn{',
      '  height:20px!important;min-height:20px!important;',
      '  padding:0 8px!important;',
      '  border:0!important;border-radius:var(--dsw-radius-sm)!important;',
      '  background:transparent!important;',
      '  color:var(--dsw-alias-label-secondary)!important;',
      '  font:inherit!important;font-size:12px!important;line-height:20px!important;',
      '}',
      'html[data-ahig-statusbar="1"] [data-composer-dock] .cm-btn:hover{',
      '  background:var(--dsw-alias-interactive-bg-hover)!important;',
      '  color:var(--dsw-alias-label-primary)!important;',
      '}',
      /* 会话费用那串（金额 + 命中率 + 输入/缓存/输出）原来挤成 11px 一坨：
       * 统一 12px，金额用次级色、明细用三级色，靠颜色分主次而不是靠字号堆。 */
      'html[data-ahig-statusbar="1"] [data-composer-dock] .cm-dp{',
      '  font-size:12px!important;line-height:20px!important;',
      '  color:var(--dsw-alias-label-secondary)!important;',
      '  font-variant-numeric:tabular-nums;',
      '}',
      'html[data-ahig-statusbar="1"] [data-composer-dock] .cm-dp .cm-dl{',
      '  color:inherit;',
      '}',
      /* 兜底：若某个 profile 真的把内容塞进了 shell.bottom，这一行也按同一套排版走 */
      'html[data-ahig-statusbar="1"] [data-shell-bottom]{',
      '  background:transparent!important;',
      '  opacity:.8;',
      '  transition:opacity .18s ease;',
      '  font-variant-numeric:tabular-nums;',
      '}',
      'html[data-ahig-statusbar="1"] [data-shell-bottom]:hover,',
      'html[data-ahig-statusbar="1"] [data-shell-bottom]:focus-within{opacity:1}',

      /* ==== L2 材质：区分控件与内容（HIG Layout / Materials）====
       * 只动 composer 输入卡：它是唯一「浮在可滚动内容之上」的控件，
       * 半透明 + 模糊才有东西可透。侧栏背后是纯窗口底色，模糊等于白烧 GPU，
       * 所以侧栏只加一条 0.5px 分界，不加 backdrop-filter。
       * 阴影直接复用宿主的 --dsw-elevation-prominent，不另造数值。
       */
      'html[data-ahig-material="1"] [data-composer-card]{',
      '  background: color-mix(in srgb, var(--dsw-specific-input-major) 88%, transparent) !important;',
      '  -webkit-backdrop-filter: blur(24px) saturate(180%);',
      '  backdrop-filter: blur(24px) saturate(180%);',
      /* 注意：--dsw-elevation-prominent 本身就含 elevation-stroke（0 0 0 .5px 描边），
       * 卡片自己又把 --dsw-elevation-stroke-color 绑到 border-l2，
       * 所以这里不再另外叠描边，避免两条 0.5px 线叠在一起。 */
      '  box-shadow: var(--dsw-elevation-prominent) !important;',
      '  transition: box-shadow .18s ease, background-color .18s ease;',
      '}',
      'html[data-ahig-material="1"] [data-composer-card]:focus-within{',
      '  box-shadow: var(--dsw-elevation-prominent), 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, transparent) !important;',
      '}',

      /* 侧栏分界：宿主 centerCol 是 border-left:none，侧栏与主区之间本来没有线。
       * HIG：分组靠负空间/容器/分隔线 —— 补一条 0.5px 半透明线就够，不动留白。 */
      'html[data-ahig-material="1"] [data-slot="sidebar"] > div{',
      '  box-shadow: inset -.5px 0 0 var(--dsw-alias-border-l2);',
      '}',

      /* 状态栏细线：代替整块底色（与 statusbar 那档的「低存在感」配套） */
      'html[data-ahig-material="1"] [data-shell-bottom]{',
      '  box-shadow: inset 0 .5px 0 var(--dsw-alias-border-l1);',
      '}',

      /* ==== L2 间距节奏 ====
       * 对话流行距：宿主是 margin-top:var(--dsh-chat-flow-gap,6px)，变量按「组」在
       * 子元素上另声明 12px/16px 特例。这里只抬默认值、不写 !important，
       * 让宿主的特例继续赢（否则会把「一轮对话内部/轮与轮之间」的层级压平）。
       */
      'html[data-ahig-rhythm="1"] [data-slot="conversation.chat.flow"]{--dsh-chat-flow-gap:10px}',
      /* 输入卡内间距 12→14、顶部 8→10 */
      'html[data-ahig-rhythm="1"] [data-composer-card]{gap:14px;padding-top:10px}',
      /* 侧栏内边距 12→14：只改变量，padding 与 topStrip 的负 margin 都读它，
       * 一起跟着变，不会错位。 */
      'html[data-ahig-rhythm="1"] [data-slot="sidebar"] > div{--dsh-sidebar-inline-padding:14px}',

      /* ==== L3 布局层：顶栏紧凑 + 分段控件式视图标签 ====
       * 宿主结构（dsh-client-ui-conversation 源码实证）：
       *   <div class="…header">              ← .an3WzG_header{min-height:76px;padding:10px 28px 0 20px}
       *     <div class="…headerRow"> … [data-conversation-header-corner] … </div>
       *     <div class="…tabs">              ← margin-top:10px;padding-left:8px
       *       <div role="tablist" data-conversation-tabs>   ← 这一层有稳定属性钩子
       *         <button role="tab" aria-selected="true|false" class="…tab">
       *                                            ← 下划线式：:after 2px 主色条
       * HIG：macOS 里同级视图切换用 segmented control / toolbar 高度约 52pt，
       * 而宿主把「标题行 + 标签行」堆到 min-height 76px + 标签 42px ≈ 92px。
       */
      /* 顶栏压缩：只压最外层容器（:has 限定「含 tablist 的那个 header」，
       * 不会误伤卡片头部 .F07MqG_header 之类同名类）。 */
      'html[data-ahig-chrome="1"] header:has([data-conversation-tabs]){',
      '  min-height:62px;',
      '  padding-top:8px;',
      '}',
      /* 上下留白对称：宿主 .an3WzG_tabs 给的是 margin-top:10px + padding-bottom:10px，
       * 但顶栏整体已压到 62px，这里统一成「上 6 / 下 6」，轨道不会上紧下松。 */
      /* ==== 视图标签：分段控件的「状态样式」====
       * 几何（宽高、内边距、圆角、轨道底色）由 JS 写成元素的内联样式，
       * 只有伪元素下划线与选中态这些 CSS 独有的部分留在这里，
       * 且全部挂在 [data-ahig-tabs="1"] 上——只有 JS 决定「装得下」时才生效。
       */
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"]{position:relative;isolation:isolate}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"]::before{content:"";position:absolute;top:var(--ahig-seg-inset,4px);bottom:var(--ahig-seg-inset,4px);left:var(--ahig-seg-inset,4px);width:var(--ahig-seg-w,0px);box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-ahig-seg-pill,var(--dsw-alias-bg-layer-3));transform:translate3d(var(--ahig-seg-x,0px),0,0);transition:transform 180ms ease,width 180ms ease;will-change:transform,width;pointer-events:none;z-index:0}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"]{background:transparent!important;color:var(--dsw-alias-label-secondary)!important;transition:color 180ms ease}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"]::after{display:none!important}',
      // 宿主把标签包在 .tabLabel{display:block;max-width:88px} 里：块级 + 上限会让量宽恒等于 88，
      // 分段于是被撑到 112px（截图里轨道右侧多出一截空白）。改成 inline-block 才能量到真实文字宽。
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"] [class*="tabLabel"]{display:inline-block;max-width:none;overflow:visible;text-overflow:clip;white-space:nowrap}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"][data-ahig-tabs-fit="truncate"] > [role="tab"]{overflow:hidden}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"][data-ahig-tabs-fit="truncate"] > [role="tab"] [class*="tabLabel"]{display:block;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"]:hover{color:var(--dsw-alias-label-primary)!important}',
      // 分段控件里未选项是常规字重（宿主下划线版是 500）：重量差本身就是「选中」的信号，
      // 两者都粗会让整条看起来比实际更重（对照 mock 实测 400/600）。
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"]:not([aria-selected="true"]){font-weight:400!important}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"] > [role="tab"][aria-selected="true"]{color:var(--dsw-alias-label-primary)!important;font-weight:600}',
      'html[data-ahig-chrome="1"] [data-ahig-tabs="1"][data-ahig-tabs-size="sm"] > [role="tab"][aria-selected="true"]{font-weight:500}',
      // 同名标签只留 title 提示（「上下文（来源 billion-context）」），不再画角标数字：
      // 角标会顶在标签上方、与分段控件抢视觉层，mock 里也没有它。
      '@media (prefers-reduced-motion:reduce){html[data-ahig-chrome="1"] [data-ahig-tabs="1"]::before{transition:none}}',

      /* ==== L3 阅读宽度 ====
       * 正文与输入卡同宽对齐（HIG Layout：内容与控件对齐、单栏控制在舒适行宽内）。
       * 两个变量都在 :root 层生效，所以走 token 层（measure 组），这里只把
       * composer 卡与正文对齐时需要的左右留白补上。
       */
      'html[data-ahig-measure="1"] [data-composer-card]{margin-inline:auto}',

      /* ==== 控件行统一（composer 芯片行）====
       * 一行里四种来源、四种盒型（全部来自各自源码，非推测）：
       *   「古籍」   dsh-literature-agents 的 .dslt-btn：高 28px、1px 实线、radius 8、
       *              字号 12px、opacity .72
       *   「记忆·智能」dsh-prime-memory 的 .dsh-mem-pill-hit：视觉高 24px、无底无边，
       *              开启时走 border-image 流光
       *   「专家」   @michengai/dsh-agency-agents 的 .aag-btn-wrap > button：
       *              纯文字 13px、padding 0 8、无描边
       *   「完全权限」「模型」宿主自己的槽（conversation.input.permission / .model）
       * HIG：同类职责的控件共用一套几何与字重，差别只体现在状态色上。
       * 因此这里只统一「盒子 + 字体 + 间距」，不碰各自的强调色 ——
       * 强调色表达的是状态（古籍开着、记忆流光、权限等级），统一掉反而丢信息。
       */
      'html[data-ahig-chips="1"] [data-composer-card] :is(',
      '  [data-slot="conversation.input.permission"] button,',
      '  [data-slot="conversation.input.model"] button,',
      '  [data-slot="conversation.input.right"] button,',
      '  .dslt-btn,',
      '  .aag-btn-wrap button,',
      '  .dsh-mem-pill-hit',
      '){',
      '  box-sizing:border-box!important;',
      '  height:26px!important;min-height:26px!important;',
      '  padding:0 9px!important;',
      '  border-radius:var(--dsw-radius-sm)!important;',
      '  font-size:12px!important;font-weight:500!important;line-height:18px!important;',
      '  gap:5px!important;',
      '  display:inline-flex!important;align-items:center!important;justify-content:center;',
      '  white-space:nowrap;',
      '}',
      /* 模型位里的推理档位（「High」「Auto」这类）是宿主 ModelSelect 的一个子 span：
       * ._9r0rkG_triggerEffort{overflow:hidden;text-overflow:ellipsis;flex-shrink:1000}。
       * 它自己开 overflow:hidden，行高一旦小于字面高度，「g」的下伸部就被行盒裁掉
       * （用户实测：High 被切）。所以这一段：①行高给足 18px；②不参与收缩——
       * 模型名过长时先省略模型名，档位保持完整可读。 */
      'html[data-ahig-chips="1"] [data-slot="conversation.input.model"] [class*="_triggerEffort"]{',
      '  flex-shrink:0;',
      '  line-height:18px;',
      '  padding-bottom:1px;',
      '}',
      /* 古籍：1px 实线比邻居重，降到 0.5px；opacity .72 让它比邻居淡一档，归 1
       * （HIG Accessibility：要降存在感不该靠压低文字不透明度） */
      'html[data-ahig-chips="1"] [data-composer-card] .dslt-btn{',
      '  opacity:1!important;border-width:.5px!important;',
      '}',
      /* 古籍去掉前导 logo（2026-12-27 用户要求）：只留「古籍」+ 状态圆点。
       * 限定在 [data-composer-card] 里，设置页标题里的同一个 .dslt-icon 不受影响。 */
      'html[data-ahig-chips="1"] [data-composer-card] .dslt-btn .dslt-icon{display:none!important}',
      /* 专家：原本是纯文字，补一条 0.5px 淡描边，与左边两颗有框的芯片同一套语法 */
      'html[data-ahig-chips="1"] [data-composer-card] .aag-btn-wrap button{',
      '  border:.5px solid var(--dsw-alias-border-l1);',
      '  background:transparent;',
      '  color:var(--dsw-alias-label-secondary);',
      '}',
      /* 「+」：宿主的命令入口。aria-haspopup="listbox" 是它唯一不随哈希类名漂移的钩子 */
      'html[data-ahig-chips="1"] [data-composer-card] button[aria-haspopup="listbox"]{',
      '  height:26px!important;min-height:26px!important;',
      '  width:26px!important;padding:0!important;',
      '  border-radius:var(--dsw-radius-sm)!important;',
      '}',

      /* ==== 电脑控制胶囊（dsh-windows-mcp 的 button.dwmc-pill）====
       * 它在 conversation.input.left（ENTRY_ORDER 24），原样式逐字读自
       * dsh-windows-mcp@0.2.24 lib/client.js：
       *   .dwmc-pill{height:28px;padding:0 8px;gap:6px;font-size:13px;font-weight:500;line-height:20px;border-radius:radius-sm}
       *   .dwmc-dot{width:6px;height:6px}，开/异常时各带 3px 光晕；.dwmc-icon{14px}；.dwmc-label 文字
       * v0.10.16 起和同排的「古籍」「记忆·智能」统一语法（用户 2026-12-27 要求）：
       *   度量与「控件行统一」同源：26px 高 / padding 0 9px / gap 5 / radius-sm / 12px·500 / 行高 18px；
       *   底色一律透明，状态只用「彩色细描边 + 同色文字」表达（古籍=白、记忆=蓝，本胶囊=绿/琥珀）：
       *     开(on)  描边与文字 = 成功色；异常(warn) = 警示色；关(off) = label-secondary + border-l1。
       *   文字色 = color-mix(状态色 55%, label-primary)：浅色下被近黑的 label-primary 压深
       *     （绿 #19743d 约 5.8:1、琥珀 #8e5f10 约 5.5:1，12px 小字过 4.5:1），深色下被近白的
       *     label-primary 提亮（约 8.5:1），一套规则两套主题都达标；描边用 70% 混色（非文字对比 ≥3:1）。
       *   可见文字改成「控制电脑」：DOM 文本与 aria-label 仍是 dsh-windows-mcp 写的「AI 控制电脑」，
       *     只把 .dwmc-label 字号归零、用 ::after 画「控制电脑」，读屏与提示不受影响。
       * 保留宿主 role=switch / aria-checked / aria-label / title 与 focus-visible 环。
       */
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill{',
      '  box-sizing:border-box!important;',
      '  height:26px!important;min-height:26px!important;',
      '  padding:0 9px!important;',
      '  gap:5px!important;',
      '  border-radius:var(--dsw-radius-sm)!important;',
      '  border:.5px solid var(--dsw-alias-border-l1)!important;',
      '  background-color:transparent!important;',
      '  font-size:12px!important;font-weight:500!important;line-height:18px!important;',
      '  color:var(--dsw-alias-label-secondary)!important;',
      '}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill:hover{',
      '  background-color:var(--dsw-alias-interactive-bg-hover)!important;',
      '}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill[data-state="off"]{',
      '  border-color:var(--dsw-alias-border-l1)!important;',
      '}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill .dwmc-dot{display:none!important}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill .dwmc-icon{display:none!important}',
      /* 可见文字「控制电脑」：DOM 里的原文与 aria-label 不动。display 用 !important 覆盖宿主
       * @media (max-width:860px){.dwmc-label{display:none}} —— 图标已被我们隐藏，再藏字就成空按钮了。 */
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill .dwmc-label{',
      '  display:inline-block!important;font-size:0!important;line-height:0!important;',
      '}',
      "html[data-ahig-dwmc=\"1\"] [data-composer-card] button.dwmc-pill .dwmc-label::after{",
      "  content:'控制电脑';",
      '  font-size:12px!important;font-weight:500!important;line-height:18px!important;',
      '}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill[data-state="on"]{',
      '  background-color:transparent!important;',
      '  border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 70%, var(--dsw-alias-label-primary))!important;',
      '  color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-label-primary))!important;',
      '}',
      'html[data-ahig-dwmc="1"] [data-composer-card] button.dwmc-pill[data-state="warn"]{',
      '  background-color:transparent!important;',
      '  border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 70%, var(--dsw-alias-label-primary))!important;',
      '  color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-label-primary))!important;',
      '}',

      /* ==== 芯片三档渐进披露（v0.10.21）====
       * 用户要求：空间充足时显示 logo，有一点不充足时删掉 logo 只留文字，再不充足就删掉文字只留 logo。
       * 作用对象是之前去掉图标的两枚芯片：古籍 .dslt-btn .dslt-icon 与 控制电脑 .dwmc-icon。
       * 档位由 JS 实测写入卡片的 data-ahig-chipfit：
       *   full = logo + 文字（空间充足）；text = 只留文字（默认，即 v0.10.15 起的观感）；icon = 只留 logo（最紧）。
       * full 档为了在 912px 卡片里把两枚 logo 塞进同一行，把左侧工具芯片间距从 12px 收到 8px
       * （只动 gap，不动任何芯片的盒子尺寸 —— 同一排控件仍然同高同圆角同字号）。
       * icon 档：hide 文字（和古籍的 6px 状态点），只留 14px logo，盒子保持 26×26 方形，和「+」同宽；
       * 状态色（古籍蓝 / 控制电脑绿·琥珀·灰）通过 color 留在 logo 上，不靠文字也能辨认。
       */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="full"] [class*="_tools"]{',
      '  gap:8px!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="full"] .dslt-btn .dslt-icon{',
      '  display:block!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="full"] button.dwmc-pill .dwmc-icon{',
      '  display:block!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] .dslt-btn,',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] button.dwmc-pill{',
      '  width:26px!important;padding:0!important;gap:0!important;justify-content:center!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] .dslt-btn .dslt-icon{',
      '  display:block!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] .dslt-btn .dslt-label,',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] .dslt-btn .dslt-dot{',
      '  display:none!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] button.dwmc-pill .dwmc-icon{',
      '  display:block!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-chipfit="icon"] button.dwmc-pill .dwmc-label{',
      '  display:none!important;',
      '}',

      /* ==== 右侧边栏：环 → 麦克风 → 发送 竖排（常驻，v0.10.19）====
       * 用户说明：竖排的目的是腾出横向空间让其它控件尽量保持一行，空间足够时也保持竖排。
       * 所以不再等「宿主换行」才启用：只要「控件行统一」(chips) 开着，就给每张输入卡打
       * [data-ahig-rail="1"]，卡片最右 56px 是独立边栏（::after 画 .5px 竖线），
       * 输入区 .scroll 让出 56px（margin-right），输入文字永远不会进入边栏。
       * 左侧仍是宿主原生的 flex 行：配合 measure 层把输入卡上限放宽到 900px 后，
       * 常规宽度下工具芯片 + 设计模式/识图/模型 全部落在同一行；更窄时由宿主自己换行。
       * row 不再写 min-height / grid，高度全由内容撑开（不替输入文字多留高度）。
       * v0.10.23 按 HIG 统一间距：边栏 56px（7×8），控制中线距边缘 28px；
       * v0.10.25 起所有高度统一为固定紧凑档并钉在右下（见下方规则）：
       *   环 24、麦克风 24（图标 16）、发送 32；自下而上 bottom 12 / 52 / 84，
       *   单行卡 120 高时恰好顶环距上 12；输入框变高时这三件大小与屏幕位置不变。
       * 环内百分比数字隐藏，aria-label 不变。
       * 结构（真实 DOM 实测）：
       *   [data-composer-card]（position:relative，flex column，padding-top 10，gap 14）
       *     ├ div.scroll（输入区）
       *     └ div.row > .tools（+ / modes / input.left）
       *               > .trailing > .standardControls（设计模式 / 识图 / model）
       *                           > .activity（麦克风）
       *                           > button.primary（发送/停止）
       */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"]{',
      '  position:relative!important;min-height:120px!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"]::after{',
      '  content:"";position:absolute!important;top:0!important;bottom:0!important;right:56px!important;',
      '  width:.5px!important;background:var(--dsw-alias-border-l2);pointer-events:none;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] > [class*="_scroll"]{',
      '  margin-right:56px!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] > [class*="_row"]{',
      '  position:static!important;',
      '  padding-right:64px!important;',
      '  margin-top:auto!important;',
      '}',
      /* 模型槽里的两层 relative 包装要去掉，环/麦克风/发送才能相对卡片绝对定位 */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-slot="conversation.input.model"] > div{',
      '  position:static!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-slot="conversation.input.model"] div:has(> [data-ahig-ring="1"]){',
      '  position:static!important;',
      '}',
      /* v0.10.25：右侧控件大小与位置固定（钉在卡片右下角，不随输入框变高而移动/缩放）
       * 几何单一来源：发送 32×32（right 12 / bottom 12）；麦克风 24×24（right 16 / bottom 52）；
       * 环 24×24（right 16 / bottom 84）。三者圆心同在距右 28px 的中线上；
       * 自下而上间距：发送底 12 → 发送顶 → 8 → 麦克风顶 → 8 → 环顶，共占底部 108px。
       * 单行卡由 min-height 120 补足到 120（环顶仍距上边 12）；输入框变高时卡片向上长、
       * 底边不动，右侧三件保持在原来的屏幕位置不变，大小恒为 24/24/32。
       * 左侧控件行用 margin-top:auto 钉在卡底，新增高度只留在输入区与控件行之间。 */
      /* 环：24×24；数字隐藏 */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-ahig-ring="1"]{',
      '  position:absolute!important;right:16px!important;bottom:84px!important;top:auto!important;',
      '  display:flex!important;align-items:center!important;justify-content:center!important;',
      '  width:24px!important;height:24px!important;min-height:24px!important;',
      '  padding:0!important;gap:0!important;border-radius:999px!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-ahig-ring="1"] svg{',
      '  width:24px!important;height:24px!important;flex:none;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-ahig-ring="1"] > span{',
      '  display:none!important;',
      '}',
      /* 麦克风：外层站位 24×24，按钮本体 24×24，图标 16px */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [class*="_activity"]{',
      '  position:absolute!important;right:16px!important;bottom:52px!important;top:auto!important;',
      '  width:24px!important;height:24px!important;align-items:center!important;justify-content:center!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-slot="conversation.input.activity"] button{',
      '  display:inline-flex!important;align-items:center!important;justify-content:center!important;',
      '  width:24px!important;height:24px!important;min-height:24px!important;padding:0!important;',
      '}',
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] [data-slot="conversation.input.activity"] button svg{',
      '  width:16px!important;height:16px!important;',
      '}',
      /* 发送/停止：32×32 恒钉右下 */
      'html[data-ahig-chips="1"] [data-composer-card][data-ahig-rail="1"] > [class*="_row"] > [class*="_trailing"] > [class*="_primary"]{',
      '  position:absolute!important;right:12px!important;bottom:12px!important;top:auto!important;',
      '  width:32px!important;height:32px!important;min-height:32px!important;',
      '}',
      /* ==== 侧栏 ====
       * 选择器纪律：DOM 上只有两种稳定钩子 —— [data-slot="sidebar"] 锚点、行上的
       * [data-row-key="session:<id>" | "workspace:<key>"]。类名是 Vite 的
       * `<hash>_<localName>` 形式，所以这里一律用 [class*="_localName"] 匹配「本名」，
       * 宿主升级换了哈希前缀也不会失效。
       *
       * 基线（读自 dsh-client-ui-workspace / -sidebar 的 CSS）：
       *   会话行 .sessionRow{height:32px}、文件夹行 .projectRow{height:34px}、
       *   顶部导航 .panelRow{min-height:36px}、分组头 .sectionHeader{height:36px}
       *   → 同一块侧栏里四档行高，眼睛要重新对一次基线。
       *   HIG Layout：同一列表内行高一致；分组之间用留白分开，不用改行高来分组。
       *   时间戳 .time{color:label-tertiary;font-size:10px;line-height:16px}
       *   → 全侧栏最小的字，也是更新频率最高的信息。
       *   行内动作 .iconButton{width:16px;height:16px} → 命中区 16px。
       *   选中 .selected{background:interactive-bg-hover} 与 hover 同色 → 选中不可辨。
       */
      /* 1. 行高：会话/文件夹 34px，顶部导航 34px（原 36）——一套基线 */
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] :is([class*="_sessionRow"],[class*="_projectRow"]){',
      '  height:34px;min-height:34px;',
      '}',
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [class*="panelRow"]{',
      '  min-height:34px;padding-top:6px;padding-bottom:6px;',
      '}',
      /* 2. 时间戳：10px → 11px（仍是全侧栏最小一级，但不再是「注释级」），数字等宽不跳 */
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [class*="_time"]{',
      '  font-size:11px;line-height:16px;',
      '  font-variant-numeric:tabular-nums;',
      '  letter-spacing:0;',
      '}',
      /* 3. 行内动作按钮：16×16 → 24×24 命中区（图标仍是 16，不放大字形）。
       *    行上的 .rowActions 原本写死 height:20px，跟着放到 24 才不会把按钮裁掉。 */
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [data-row-key] [class*="iconButton"]{',
      '  width:24px;height:24px;border-radius:var(--dsw-radius-sm);',
      '}',
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [data-row-key] [class*="rowActions"]{',
      '  height:24px;',
      '}',
      /* 4. 选中态与悬停分开：选中 = 主色 9% 底 + 0.5px 内描边；悬停保持宿主那层淡底 */
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [data-row-key][class*="selected"]{',
      '  background:color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);',
      '  box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l2);',
      '}',
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] [data-row-key][class*="selected"]:hover{',
      '  background:color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent);',
      '}',
      /* 5. 侧栏用量卡（dsh-cost-meter 的 .cm-*，这几个类名没被哈希，可以直接用）：
       *    顶部那道分隔线是 1px，宿主其余分界线都是 .5px → 对齐；
       *    金额与 token 统一等宽数字，扫读时不会左右跳。 */
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] .cm-bbox{border-top-width:.5px;padding-top:10px}',
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] :is(.cm-footer-stack,.cm-bbox,.cm-bal-line,.cm-foot,.cm-today-values){',
      '  font-variant-numeric:tabular-nums;',
      '}',
      'html[data-ahig-sidebar="1"] [data-slot="sidebar"] .cm-today-values > [data-cm-today]{',
      '  font-size:12px;line-height:18px;',
      '}',

      /* ==== 切换动画（HIG Motion：有目的、简短、可关）====
       * 1) 侧栏收起/展开：宿主把三列宽度写成 frame 上的内联 grid-template-columns，
       *    并自带一条 `.frame[data-animating]{transition:grid-template-columns
       *    var(--ds-transition-duration-slow) var(--ds-ease-in-out)}` —— 即 0.3s 的
       *    通用 ease-in-out，起步和收尾一样快，中段显得「发木」。
       *    frame 没有常驻 data 属性，用 :has(> [data-shell-bottom]) 定位它（bottomRow
       *    是 frame 的直接子元素）；拖动分隔线时（[data-dragging]）必须禁用过渡，
       *    否则列宽会拖着鼠标走。
       * 2) 切换会话：主区内容不换节点、只改 [data-conversation-session] 的值，
       *    CSS 无法感知 —— 由下面的 MutationObserver 打一次 data-ahig-enter 再放动画。
       */
      'html[data-ahig-transition="1"] div:has(> [data-shell-bottom])[data-animating]:not([data-dragging]){',
      '  transition:grid-template-columns .34s cubic-bezier(.32,.72,0,1);',
      '}',
      'html[data-ahig-transition="1"] [data-conversation-content][data-ahig-enter="1"] [data-conversation-scroll]{',
      '  animation:ahig-enter .22s cubic-bezier(.32,.72,0,1) both;',
      '}',
      '@keyframes ahig-enter{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',


      // ==== 会话树拖拽（v0.10.0：只装饰，不接管）====
      // 拖影、落点线、顺序提交都在宿主的 workspace bundle 里；这里只给
      // 「源行」与「宿主生成的拖影克隆体」上色，不改任何几何。
      // 压暗只在「源行」上生效：属性是在 dragstart 的下一帧才打的，那时宿主已经把
      // 整行克隆交给 setDragImage 了（useRowDragPreview：cloneNode(true) → body.append → setDragImage），
      // 所以拖影快照里不含这个属性，不会把拖影一起压暗。
      'html[data-ahig-drag="1"] [data-ahig-src="1"]{opacity:.45;transition:opacity 120ms ease}',
      '@media (prefers-reduced-motion:reduce){html[data-ahig-drag="1"] [data-ahig-src="1"]{transition:none}}',
      // 宿主拖影是行的位图快照（useRowDragPreview 克隆后 setDragImage），
      // 圆角与阴影必须画在克隆体上，才会被一起快照带走。
      '[class*="_dragPreview"]{border-radius:var(--dsw-radius-md);box-shadow:var(--dsw-elevation-panel,0 8px 24px #00000040);overflow:hidden}',
      // v0.10.1 浮卡（默认关）：拖影换成透明图后，真正跟手的是这张卡。
      // 尺寸由 JS 按源行 rect 写死，内容是一份去掉交互的克隆，所以内部一律 100%。
      '.ahig-float-card{position:fixed;top:0;left:0;z-index:2147483000;box-sizing:border-box;pointer-events:none;',
      '  overflow:hidden;border-radius:calc(var(--dsw-radius-md) + 2px);',
      '  background:var(--dsw-alias-bg-layer-2,#232324);',
      '  box-shadow:var(--dsw-elevation-panel,0 10px 28px #00000070);will-change:transform}',
      '.ahig-float-card>*{width:100%!important;height:100%!important;margin:0!important;box-sizing:border-box}',
      // v0.10.2 落点提示：宿主的 dropBefore / dropAfter 类决定落点，我们只把它画成
      // 「一个槽 + 一条线」。槽是行将要占的位置（开一个等高的缺口），线是插入边界。
      // 位移一律走 170ms 的减速曲线，不跟手抖；减少动态效果时全部关掉过渡。
      '.ahig-drag-layer{position:fixed;inset:0;z-index:2147482000;pointer-events:none;contain:layout style}',
      '.ahig-drop-slot{position:absolute;box-sizing:border-box;border-radius:var(--dsw-radius-sm,9px);',
      '  background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 12%, transparent);',
      '  border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 42%, transparent);',
      '  opacity:0;transform:translateY(2px);',
      '  transition:top .17s cubic-bezier(.32,.72,0,1),left .17s cubic-bezier(.32,.72,0,1),',
      '    width .17s cubic-bezier(.32,.72,0,1),height .17s cubic-bezier(.32,.72,0,1),',
      '    opacity .14s ease,transform .18s cubic-bezier(.32,.72,0,1)}',
      '.ahig-drop-slot[data-live="1"]{opacity:1;transform:none}',
      '.ahig-drop-line{position:absolute;height:2px;border-radius:1px;',
      '  background:var(--dsw-alias-state-business-primary,#4176e6);',
      '  box-shadow:0 0 0 6px color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 10%, transparent);',
      '  opacity:0;transition:top .17s cubic-bezier(.32,.72,0,1),left .17s cubic-bezier(.32,.72,0,1),',
      '    width .17s cubic-bezier(.32,.72,0,1),opacity .14s ease}',
      '.ahig-drop-line[data-live="1"]{opacity:1}',
      '@media (prefers-reduced-motion:reduce){.ahig-drop-slot,.ahig-drop-line{transition:none}}',
      // 我们画上落点后，宿主那条 ::before/::after 渐变线就重复了；只在本插件确实在画
      // （html[data-ahig-drop="1"]）时淡掉它，画不出来时宿主的线原样还在。
      'html[data-ahig-drop="1"] [class*="_dropBefore"]::before,html[data-ahig-drop="1"] [class*="_dropAfter"]::after{opacity:0;transition:opacity .12s ease}',
      /* ==== 设计模式开关搬运（第三方 dock 槽 → 模型槽左侧）==== */
      /* 原按钮留在原槽里，只是不可见：React 那边不知道我们动过它，卸载时
         只要把这个属性摘掉就复原。代理按钮是我们自己的节点，样式与芯片行同源。 */
      '[data-ahig-design-hidden="1"]{display:none!important}',
      '.ahig-design-chip{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:0;height:26px;',
      '  width:26px;min-width:26px;min-height:26px;padding:0;border-radius:var(--dsw-radius-sm);border:.5px solid var(--dsw-alias-border-l1);',
      '  background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500;line-height:18px;',
      '  cursor:pointer;white-space:nowrap;transition:background-color .15s ease,color .15s ease,border-color .15s ease}',
      '.ahig-design-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.ahig-design-chip:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}',
      '.ahig-design-chip .ahig-design-dot{width:7px;height:7px;border-radius:50%;flex:none;',
      '  background:var(--dsw-alias-label-tertiary);opacity:.55;transition:background-color .15s ease,opacity .15s ease}',
      '.ahig-design-chip[data-on="1"]{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-business-primary)}',
      '.ahig-design-chip[data-on="1"] .ahig-design-dot{background:var(--dsw-alias-state-business-primary);opacity:1}',
      '.ahig-design-chip .ahig-design-state{color:var(--dsw-alias-label-tertiary);font-weight:400}',
      '.ahig-design-chip[data-on="1"] .ahig-design-state{color:var(--dsw-alias-state-business-primary)}',
      /* ==== 跟随系统「减少动态效果」（HIG Motion）====
       * 基座 CSS 全文只有 1 处 prefers-reduced-motion，覆盖不到 tabs 指示器、
       * 侧栏过渡等。这里只压时长，不改 iteration-count，避免把转圈类动画冻住。
       */
      '@media (prefers-reduced-motion:reduce){',
      '  html[data-ahig-motion="1"] *,',
      '  html[data-ahig-motion="1"] *::before,',
      '  html[data-ahig-motion="1"] *::after{',
      '    animation-duration:.01ms!important;',
      '    transition-duration:.01ms!important;',
      '    scroll-behavior:auto!important;',
      '  }',
      '}',

      /* 连续圆角（squircle）
       * DSH 自己的 CSS 里已有 @supports (corner-shape:superellipse(1.5)) 分支，
       * 说明宿主留了这个钩子；这里只对「圆角矩形控件」生效，不影响圆形/图片。
       * 不支持 corner-shape 的引擎整段无效。
       */
      '@supports (corner-shape:superellipse(1.2)){',
      '  html[data-ahig-squircle="1"] button,',
      '  html[data-ahig-squircle="1"] [role="button"]{corner-shape:superellipse(1.2)}',
      '}',
      /* ==== 思考流逐字动画（v0.10.27）====
       * 原 Markdown 根留原位、由 React 继续更新；只把它自己的直接子元素压成透明，
       * 上面叠一份不接事件、不参与选区的重影（ghost）。不能把 opacity:0 加在根上，
       * 否则叠在根里的重影也会一起消失。 */
      'html[data-ahig-thinking="1"] [data-ahig-think-orig="1"]{position:relative}',
      'html[data-ahig-thinking="1"] [data-ahig-think-orig="1"] > :not([data-ahig-think-ghost]){opacity:0!important}',
      '[data-ahig-think-ghost="1"]{position:absolute!important;left:0!important;top:0!important;',
      '  width:100%!important;margin:0!important;pointer-events:none!important;user-select:none!important;',
      '  -webkit-user-select:none!important;z-index:0}',
      '@keyframes ahig-think-in{',
      '  0%{opacity:0;transform:translate3d(0,.3em,0);filter:blur(2px)}',
      '  100%{opacity:1;transform:none;filter:none}',
      '}',
      '.ahig-think-ch{display:inline-block;white-space:pre;animation:ahig-think-in 280ms cubic-bezier(.2,0,0,1) both;',
      '  animation-delay:var(--ahig-think-delay,0ms)}',
      '.ahig-think-word{display:inline-block;white-space:nowrap}',
      /* v0.10.28：流式输出里新出现的段落/列表/代码块等，整块轻上移淡入。
       * 只由同步器打给「首次出现的整块」，旧块不重播；动画层删掉克隆时原件自动恢复。 */
      '@keyframes ahig-flow-block-in{from{opacity:0;transform:translate3d(0,.5em,0)}to{opacity:1;transform:none}}',
      '.ahig-flow-enter{animation:ahig-flow-block-in 420ms cubic-bezier(.22,1,.36,1) both}',
      '@media (prefers-reduced-motion:reduce){.ahig-think-ch,.ahig-flow-enter{animation:none!important}}',
    ].join('\n')

    function installStyle() {
      if (rt.styleEl && rt.styleEl.isConnected) return
      const el = document.createElement('style')
      el.setAttribute(STYLE_ATTR, PACKAGE_ID)
      el.textContent = CSS
      document.head.appendChild(el)
      rt.styleEl = el
    }

    // ==== 会话区拖拽重排（只做表现层）====
    // ---------------------------------------------------------------------
    // 宿主（dsh-client-ui-workspace）自己就实现了 HTML5 拖拽换序：
    //   行上 draggable，dragstart 里 setData("text/plain", id)，
    //   dragover 用行上下半决定 before/after，drop 后走 sessionDragOrder →
    //   setSessionOrder（全仓唯一写入方，客户端服务里没有换序 API）。
    // 所以这里**只画东西，不改顺序**：拿起来的是我们自己画的浮卡，原位置换成
    // 灰块，其余行让位；松手时把浮卡吸附到落点，真正的提交仍由宿主的 drop 完成。
    //
    // ---------------------------------------------------------------------
    // 会话树拖拽：装饰层（v0.10.0）
    //
    // 宿主（dsh-client-ui-workspace bundle）已经把拖拽做完整了：
    //   · 拖影      useRowDragPreview(...) 克隆整行后 setDragImage（:2540 / :2586）
    //   · 落点标记  行上 dropBefore / dropAfter 类 + ::before/::after 渐变线（:2561）
    //   · 提交      commitSessionDrag → sessionDragOrder → setSessionOrder（:3253）
    // 所以这里一律**不接管提交**：不 preventDefault、不碰 text/plain、不隐藏源行
    // （visibility:hidden 会直接中止 Chromium 的原生拖拽）。
    // 默认只做两件纯装饰：给源行打一个属性让它淡出；宿主生成的拖影上补圆角与阴影。
    // 打开「浮卡」后（默认关）才多接管一步 setDragImage：把宿主的位图拖影换成
    // 1×1 透明图，另画一张 fixed 卡片跟手 —— 次序见 dragStartCard 的注释。
    // ---------------------------------------------------------------------
    const DRAG_ROW_SEL = '[data-row-key^="session:"]'
    const DRAG_SRC_ATTR = 'data-ahig-src'
    const DRAG_MARK_SEL = '[class*="_dropBefore"],[class*="_dropAfter"]'
    const DRAG_PREVIEW_SEL = '[class*="_dragPreview"]'

    function dragRowOf(node) {
      return node && node.closest ? node.closest(DRAG_ROW_SEL) : null
    }

    function dragOverRow() {
      const el = document.querySelector(DRAG_MARK_SEL)
      return el && el.getAttribute ? el : null
    }

    /** 只读快照：给 dshAppleHig.drag()、设置页与 beacon 用，不写任何状态。 */
    function dragSnapshot() {
      const src = rt.dragSrc
      const over = dragOverRow()
      return {
        active: !!(src && src.isConnected),
        source: src ? src.getAttribute('data-row-key') || '' : '',
        over: over ? over.getAttribute('data-row-key') || '' : '',
        marker: over ? (/dropAfter/.test(String(over.className)) ? 'after' : 'before') : '',
        previews: document.querySelectorAll(DRAG_PREVIEW_SEL).length,
        dimmed: !!(src && src.hasAttribute(DRAG_SRC_ATTR)),
        mode: rt.dragCard ? 'card' : src ? 'decor' : '',
        landing: rt.dragLanding || '',
        slot: rt.dragSlot
          ? (function () {
              const r = rt.dragSlot.getBoundingClientRect()
              return [r.left, r.top, r.width, r.height].map(Math.round).join(',')
            })()
          : '',
        card: !!(rt.dragCard && rt.dragCard.isConnected),
        order: (function () {
          const out = []
          for (const el of document.querySelectorAll(DRAG_ROW_SEL)) {
            out.push(el.getAttribute('data-row-key') || '')
          }
          return out
        })(),
      }
    }

    function dragClear() {
      const src = rt.dragSrc
      if (src && src.removeAttribute) src.removeAttribute(DRAG_SRC_ATTR)
      rt.dragSrc = null
    }

    // ---- 浮卡（V2，默认关）---------------------------------------------
    const TRANSPARENT_GIF =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

    /** setDragImage 用的透明占位：必须已渲染（不能 display:none），否则这张图不出来 */
    function dragTransparent() {
      if (rt.dragGhost && rt.dragGhost.isConnected) return rt.dragGhost
      const img = document.createElement('img')
      img.setAttribute('alt', '')
      img.setAttribute('aria-hidden', 'true')
      img.src = TRANSPARENT_GIF
      img.style.cssText =
        'position:fixed;top:-16px;left:-16px;width:1px;height:1px;pointer-events:none;opacity:.01'
      document.body.appendChild(img)
      rt.dragGhost = img
      return img
    }

    /** 把源行克隆成一张 fixed 卡片：去掉交互与身份属性，尺寸/字体沿用源行 */
    function dragBuildCard(row, e) {
      dragCardClear()
      if (!row || !row.cloneNode) return null
      const rect = row.getBoundingClientRect()
      const cs = getComputedStyle(row)
      const card = document.createElement('div')
      card.className = 'ahig-float-card'
      card.setAttribute('aria-hidden', 'true')
      card.setAttribute('data-ahig-card', 'live')
      card.style.width = Math.max(1, Math.round(rect.width)) + 'px'
      card.style.height = Math.max(1, Math.round(rect.height)) + 'px'
      card.style.font = cs.font
      card.style.color = cs.color
      const clone = row.cloneNode(true)
      clone.removeAttribute('data-row-key')
      clone.removeAttribute(DRAG_SRC_ATTR)
      clone.removeAttribute('draggable')
      const focusables = clone.querySelectorAll(
        'button, a[href], input, select, textarea, [tabindex], [contenteditable]',
      )
      for (const el of focusables) el.setAttribute('tabindex', '-1')
      card.appendChild(clone)
      rt.dragCardOffset =
        e && typeof e.clientX === 'number'
          ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
          : { x: 0, y: 0 }
      rt.dragCard = card
      document.body.appendChild(card)
      dragMoveCard(e)
      return card
    }

    function dragMoveCard(e) {
      const card = rt.dragCard
      if (!card || !e || typeof e.clientX !== 'number') return
      const off = rt.dragCardOffset || { x: 0, y: 0 }
      card.style.transform =
        'translate3d(' + Math.round(e.clientX - off.x) + 'px,' + Math.round(e.clientY - off.y) + 'px,0)'
    }

    function dragCardClear() {
      const card = rt.dragCard
      if (card && card.parentNode) card.parentNode.removeChild(card)
      rt.dragCard = null
      rt.dragCardOffset = null
    }

    /**
     * 冒泡阶段的 dragstart：宿主的 React onDragStart 挂在根容器上（行的祖先），
     * 它先跑完并 setDragImage(克隆体)。同一次 dragstart 里后一次调用生效，
     * 所以在这里再 setDragImage(透明图) 就能把宿主那张位图拖影顶掉。
     * capture 阶段不行 —— 那时宿主还没设，会被它随后覆盖。
     */
    function dragStartCard(e) {
      if (!prefs.dragCard) return
      const row = dragRowOf(e.target)
      if (!row) return
      const dt = e.dataTransfer
      if (!dt || typeof dt.setDragImage !== 'function') return
      try {
        dt.setDragImage(dragTransparent(), 0, 0)
      } catch (err) {
        return
      }
      dragBuildCard(row, e)
      rt.dragMode = 'card'
    }

    /** 落点层（fixed，整屏），只在拖拽期间存在 */
    function dragLayer() {
      let layer = rt.dragSlotLayer
      if (layer && layer.isConnected) return layer
      layer = document.createElement('div')
      layer.className = 'ahig-drag-layer'
      layer.setAttribute('aria-hidden', 'true')
      document.body.appendChild(layer)
      rt.dragSlotLayer = layer
      return layer
    }

    function dragDropEls() {
      const layer = dragLayer()
      if (!rt.dragSlot) {
        const slot = document.createElement('div')
        slot.className = 'ahig-drop-slot'
        const line = document.createElement('div')
        line.className = 'ahig-drop-line'
        layer.appendChild(slot)
        layer.appendChild(line)
        rt.dragSlot = slot
        rt.dragLine = line
      }
      return { slot: rt.dragSlot, line: rt.dragLine }
    }

    function dragHideDrop() {
      const { slot, line } = rt.dragSlot ? dragDropEls() : {}
      if (slot) slot.removeAttribute('data-live')
      if (line) line.removeAttribute('data-live')
      document.documentElement.removeAttribute('data-ahig-drop')
      rt.dragLanding = ''
    }

    /**
     * 落点提示的唯一依据是宿主自己的判定：它在 dragover 里用 rowHalf(e) 给目标行挂
     * dropBefore / dropAfter（跨组时 by withinGroup 不给挂）。我们只读这两个类，
     * 所以画出来的位置与真正提交的位置必然一致，不存在「插件算一套、宿主算另一套」。
     */
    function dragPaintDrop() {
      const mark = dragOverRow()
      if (!mark || !rt.dragSrc) {
        dragHideDrop()
        return
      }
      const box = mark.getBoundingClientRect()
      if (!box.height) {
        dragHideDrop()
        return
      }
      const after = /dropAfter/.test(String(mark.className))
      const { slot, line } = dragDropEls()
      const h = Math.round(box.height)
      const edge = Math.round(after ? box.bottom : box.top)
      const left = Math.round(box.left)
      const width = Math.round(box.width)
      // 槽：以插入边界为中心开一个与行等高的缺口；线：压在边界上
      slot.style.top = edge - Math.round(h / 2) + 'px'
      slot.style.left = left + 'px'
      slot.style.width = width + 'px'
      slot.style.height = h + 'px'
      line.style.top = edge - 1 + 'px'
      line.style.left = left + 'px'
      line.style.width = width + 'px'
      if (!slot.hasAttribute('data-live')) {
        slot.setAttribute('data-live', '1')
        line.setAttribute('data-live', '1')
        document.documentElement.setAttribute('data-ahig-drop', '1')
      }
      const next = (after ? 'after:' : 'before:') + (mark.getAttribute('data-row-key') || '')
      rt.dragLanding = next
    }

    // 时序：我们挂在 document 的 capture 阶段，先于宿主的 React 处理器跑；
    // 也就是说这一刻读到的是**上一帧**的 dropBefore/dropAfter。于是分两步：
    //   1. 先按上一帧的标记画（保证跟手、不闪）
    //   2. 再排一个微任务，等宿主本次把类挂好后再画一次（落点因此永远与提交一致）
    // 用微任务而不是 rAF：事件派发结束就执行、不被后台窗口节流，也不会多等一帧。
    function dragOverCard(e) {
      dragPaintDrop()
      if (typeof queueMicrotask === 'function') queueMicrotask(dragPaintDrop)
      else setTimeout(dragPaintDrop, 0)
      if (!rt.dragCard) return
      dragMoveCard(e)
    }

    // 只认宿主真正发起的会话行拖拽：宿主没给 draggable（无权限 / 空白行 / 已归档）就没有这事件
    function dragStart(e) {
      const row = dragRowOf(e.target)
      if (!row) return
      dragClear()
      rt.dragSrc = row
      // 宿主在自己的 dragstart 里克隆整行交给 setDragImage；如果我们在那之前就把源行压暗，
      // 交出去的拖影会是一张变淡的快照。所以压暗推迟到下一帧（此时拖影已经取好）。
      const paint = function () {
        if (rt.dragSrc !== row) return
        if (!row.isConnected) return
        if (row.hasAttribute(DRAG_SRC_ATTR)) return
        row.setAttribute(DRAG_SRC_ATTR, '1')
      }
      // rAF 在后台窗口 / 节流的渲染进程里可能迟迟不跑（实测无头模式下 1s 才一两帧），
      // 所以再挂一个兜底定时器：谁先到谁画，paint 自己幂等。
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(paint)
      setTimeout(paint, 48)
    }

    function dragEnd() {
      dragClear()
      dragCardClear()
      dragHideDrop()
      const layer = rt.dragSlotLayer
      rt.dragSlotLayer = null
      rt.dragSlot = null
      rt.dragLine = null
      if (layer) {
        layer.style.transition = 'opacity .12s ease'
        layer.style.opacity = '0'
        setTimeout(function () {
          if (layer.parentNode) layer.parentNode.removeChild(layer)
        }, 140)
      }
      rt.dragMode = ''
    }

    function startDragDecor() {
      rt.dragCalls = (rt.dragCalls || []).concat('start').slice(-6)
      if (rt.dragBound) return
      rt.dragBound = true
      document.addEventListener('dragstart', dragStart, true)
      // 冒泡那一条必须晚于宿主的 onDragStart（React 在根容器上委托），见 dragStartCard
      document.addEventListener('dragstart', dragStartCard, false)
      document.addEventListener('dragover', dragOverCard, true)
      document.addEventListener('dragend', dragEnd, true)
      document.addEventListener('drop', dragEnd, true)
    }

    function stopDragDecor() {
      rt.dragCalls = (rt.dragCalls || []).concat('stop').slice(-6)
      if (!rt.dragBound) return
      rt.dragBound = false
      document.removeEventListener('dragstart', dragStart, true)
      document.removeEventListener('dragstart', dragStartCard, false)
      document.removeEventListener('dragover', dragOverCard, true)
      document.removeEventListener('dragend', dragEnd, true)
      document.removeEventListener('drop', dragEnd, true)
      dragClear()
      dragCardClear()
      rt.dragMode = ''
    }
    // #region 视图标签 → 分段控件（v0.9.0 重写）
    /* 与旧版的根本区别：**先量后画**。
     * 旧版无条件把 tablist 改成 inline-flex + max-content，一旦它所在的行装不下
     * （实测轨道被父级压到 190px，而 5 个标签要 284px），就变成整排溢出、文字互压。
     * 新版先算「标签自然宽度 + 内边距 + 间隙」与「这一行还能用多宽」，
     * 装得下才改；装不下就整条保持宿主原样 —— 宁可没有分段控件，也不要挤成一团。
     * 几何走内联样式（压过任何非 !important 规则），只有伪元素与状态样式留在 CSS。
     */
    const TABS_SEL = '[data-conversation-tabs]'
    const TABS_ON = 'data-ahig-tabs'
    /* 规格直接复刻 DSH 自己的分段控件
     * （packages/client/ui-primitives/src/SegmentedTabs.module.css）：
     *   md：轨道 inset 4px / radius-lg；标签高 34 / padding 0 12 / 14px·20px
     *       选中块 radius-md + 0.5px border-l3 + bg-layer-3，transform 180ms ease 滑动
     *       未选 400 次级色，选中 600 主色
     *   sm：inset 2px / 高 30 / 选中 500（轨道圆角 = radius-md + inset）
     * 全部借用宿主自己的令牌，亮暗两套自动成立，不写死任何颜色。
     */
    const SEG_MD = { name: 'md', inset: 4, h: 34, font: 14, weight: 600, pad: 12, radius: 'var(--dsw-radius-lg, 16px)' }
    const SEG_SM = { name: 'sm', inset: 2, h: 30, font: 13, weight: 500, pad: 10, radius: 'calc(var(--dsw-radius-md) + 2px)' }
    // xs：选项多到 md/sm 都塞不下时的第三档（更矮更瘦，但仍保持等宽分段）
    const SEG_XS = { name: 'xs', inset: 2, h: 26, font: 12, weight: 500, pad: 8, radius: 'calc(var(--dsw-radius-md) + 2px)' }
    const SEG_LADDER = [SEG_MD, SEG_SM, SEG_XS]
    const SEG_TRUNC_MIN = 34
    const SEG_MIN_SEG = 44
    const SEG_PAD = 12
    // 轨道下沿与顶栏分隔线的间隙。宿主的下划线式标签靠 .tab 自己的 padding-bottom:9px 撑出
    // 这段空白，换成分段控件后按钮只剩 34px、那段 padding 被清掉，轨道就贴在发丝线上。
    // 这里由 JS 直接写在 tablist 上：CSS 那条 `div:has(> div > [data-conversation-tabs])`
    // 依赖宿主 DOM 深度，宿主一改结构就静默失效（真机上 header 仍是 52px 就是证据）。
    const SEG_GAP = 10
    const TABS_TRACK_PROPS = [
      'display', 'align-items', 'position', 'padding', 'border-radius', 'background', 'box-sizing',
      'width', 'min-width', 'max-width', 'flex', 'flex-wrap', 'gap', 'align-self', 'isolation',
      'margin-bottom', '--ahig-seg-n', '--ahig-seg-i', '--ahig-seg-inset', '--ahig-seg-x', '--ahig-seg-w',
    ]
    const TABS_BTN_PROPS = [
      'display', 'align-items', 'justify-content', 'box-sizing', 'height', 'min-height',
      'width', 'min-width', 'padding', 'margin', 'border', 'border-radius', 'font-size', 'line-height',
      'font-weight', 'color', 'background', 'flex', 'white-space', 'transition', 'position', 'z-index',
    ]

    function tabsList() {
      try {
        const all = document.querySelectorAll(TABS_SEL)
        let best = null
        let bestScore = -1
        for (const el of Array.from(all)) {
          const btns = tabsBtns(el).length
          if (!btns) continue
          // 页面上可能有多个 [data-conversation-tabs]（右栏面板也会有一个）：
          // 优先「在会话区域里的那一个」，其次按钮多的那个。
          let score = btns
          if (el.closest && el.closest('[data-conversation-region]')) score += 100
          if (score > bestScore) {
            bestScore = score
            best = el
          }
        }
        return best
      } catch {
        return null
      }
    }

    /** 只认 tablist 的直接子按钮：宿主就是 [data-conversation-tabs] > button[role=tab]，
     *  用后代选择器会把别处（例如右栏面板）的 tab 也算进来。 */
    function tabsBtns(list) {
      const out = []
      const kids = list && list.children ? Array.from(list.children) : []
      for (const el of kids) {
        if (el && el.tagName === 'BUTTON' && el.getAttribute('role') === 'tab') out.push(el)
      }
      return out
    }

    // 量文字宽：宿主把标签包在 .xxx_tabLabel{display:block;max-width:88px} 里，
    // 块级元素的 Range 量出来是盒宽（88px）而不是文字宽，所以改成「离屏 span + 同一套字体」量。
    let probeSpan = null
    let measureCtx = null
    const textWCache = new Map()
    let tabFontEnv = { fam: '', ls: 'normal' }

    // canvas 量字：不再往 DOM 里插探针 span（每次插入都要样式重算 + 布局，900ms 一轮会拖垮渲染线程）
    function textWidthCanvas(text, font, ls) {
      try {
        if (!measureCtx && typeof document !== 'undefined' && document.createElement) {
          const c = document.createElement('canvas')
          measureCtx = c && c.getContext ? c.getContext('2d') : null
        }
        if (!measureCtx) return 0
        measureCtx.font = font
        if (ls && ls !== 'normal' && 'letterSpacing' in measureCtx) measureCtx.letterSpacing = ls
        let w = measureCtx.measureText(text).width
        if (ls && ls !== 'normal' && !('letterSpacing' in measureCtx)) {
          const n = parseFloat(ls) || 0
          if (n) w += n * text.length
        }
        return w || 0
      } catch {
        return 0
      }
    }

    function tabTextWidth(btn, spec, weight) {
      const text = String(btn.textContent || '').replace(/\s+/g, ' ').trim()
      return tabTextWidthOf(text, btn, spec, weight)
    }

    function tabTextWidthOf(text, btn, spec, weight) {
      text = String(text || '').replace(/\s+/g, ' ').trim()
      if (!text) return 0
      const fw = weight ? String(weight) : '400'
      const size = spec && spec.font ? spec.font : 13
      const key = fw + '|' + size + '|' + tabFontEnv.fam + '|' + tabFontEnv.ls + '|' + text
      const hit = textWCache.get(key)
      if (hit) return hit
      let w = textWidthCanvas(text, fw + ' ' + size + 'px ' + (tabFontEnv.fam || 'system-ui'), tabFontEnv.ls)
      // canvas 不可用 / 字体串异常时退回原来的离屏 span 探针（数值一致）
      if (!w) w = legacyProbeWidth(text, btn, spec, weight)
      if (textWCache.size > 500) textWCache.clear()
      textWCache.set(key, w)
      return w
    }

    // 原实现：离屏 span 按目标字号量（保留为兜底，逻辑不变）
    function legacyProbeWidth(text, btn, spec, weight) {
      text = String(text || '').replace(/\s+/g, ' ').trim()
      try {
        const cs = getComputedStyle(btn)
        if (typeof document.createElement === 'function' && document.body) {
          if (!probeSpan || !probeSpan.isConnected) {
            probeSpan = document.createElement('span')
            probeSpan.setAttribute('aria-hidden', 'true')
            probeSpan.style.cssText =
              'position:fixed;left:-9999px;top:-9999px;visibility:hidden;white-space:pre;pointer-events:none'
            document.body.appendChild(probeSpan)
          }
          probeSpan.style.fontFamily = cs.fontFamily
          probeSpan.style.fontSize = spec && spec.font ? spec.font + 'px' : cs.fontSize
          probeSpan.style.fontWeight = weight ? String(weight) : cs.fontWeight
          probeSpan.style.letterSpacing = cs.letterSpacing
          probeSpan.textContent = text
          const w = probeSpan.getBoundingClientRect().width
          if (w) return w
        }
      } catch {}
      try {
        if (typeof document.createRange === 'function') {
          const range = document.createRange()
          range.selectNodeContents(btn)
          const rect = range.getBoundingClientRect()
          if (rect && rect.width) return rect.width
        }
      } catch {}
      return text.length * 13
    }

    /** 每个标签的「自然宽度」＝ 目标字号下的文字宽 + 两侧 12px。
     *  注意必须按**目标字号**量：宿主 .tab 是 13px，分段控件是 14px；
     *  用当前 computedStyle 量会得到 13px 的宽度（少 3px/段），
     *  随后按钮按 14px 渲染就装不下文字——这正是「上下文」被压扁的原因。 */
    /** 标签内容的自然宽：文字（按目标字号量）＋ 内联子元素（图标/缩略图）宽 ＋ 部件间隙。
     *  只量 textContent 会漏掉「Effort 轨迹」这类带图标的视图，段宽就算小 → 文字被压重叠。 */
    // 图标尺寸由宿主 CSS 定，不随 spec 变；按元素缓存，避免每次重算都读一遍矩形
    let iconWidthCache = new WeakMap()

    function tabContentWidth(b, spec) {
      const weight = b.getAttribute('aria-selected') === 'true' ? spec.weight : 400
      // 文字一律用离屏 span 按目标字号量：宿主的 .tabLabel 是 display:block + max-width:88，
      // 量盒子只会拿到 88（或不含图标），多一个带图标的视图就会把段宽算小、文字互相压。
      const text = String(b.textContent || '').replace(/\s+/g, ' ').trim()
      let w = text ? tabTextWidthOf(text, b, spec, weight) : 0
      let parts = text ? 1 : 0
      // 内联图标（svg/img）不参与文字排版，单独按实测宽计入，并留 4px 间隙
      let icons = []
      try {
        icons = b.querySelectorAll ? Array.from(b.querySelectorAll('svg,img')) : []
      } catch {}
      for (const ic of icons) {
        if (ic.getAttribute && ic.getAttribute('aria-hidden') === 'true' && ic.getAttribute('data-ahig-count') !== '1') {
          /* 图标本身仍占宽，aria-hidden 只是对读屏隐藏，不能跳过 */
        }
        let cw = iconWidthCache.get(ic) || 0
        if (!cw) {
          try {
            const r = ic.getBoundingClientRect ? ic.getBoundingClientRect() : null
            cw = r && r.width ? r.width : 0
          } catch {}
          if (!cw) {
            try {
              cw = parseFloat(ic.getAttribute('width')) || parseFloat(ic.getAttribute('height')) || 0
            } catch {}
          }
          if (cw) iconWidthCache.set(ic, cw)
        }
        if (cw) {
          w += cw
          parts += 1
        }
      }
      if (!w) w = tabTextWidth(b, spec, weight)
      if (parts > 1) w += 4 * (parts - 1)
      return w
    }

    function tabNatWidth(b, spec) {
      return Math.ceil(tabContentWidth(b, spec)) + (spec.pad || SEG_PAD) * 2
    }

    function tabsNeed(btns, spec) {
      let sum = 0
      for (const b of btns) sum += tabNatWidth(b, spec)
      return Math.ceil(sum) + spec.inset * 2
    }

    /** 这一行（tablist 的父元素）在扣掉兄弟元素后还剩多宽。 */
    function tabsRoom(list) {
      const host = list && list.parentElement
      if (!host || typeof host.getBoundingClientRect !== 'function') return 0
      const box = host.getBoundingClientRect()
      if (!box || !box.width) return 0
      let used = 16
      const kids = host.children ? Array.from(host.children) : []
      for (const sib of kids) {
        if (sib === list) continue
        const r = typeof sib.getBoundingClientRect === 'function' ? sib.getBoundingClientRect() : null
        if (r && r.width) used += r.width + 8
      }
      return Math.max(0, box.width - used)
    }

    /** 同名标签加序号（HIG：同级选项要可区分；只加视觉标记与 tooltip，不改文案）。 */
    function markDuplicates(btns) {
      const groups = new Map()
      for (const b of btns) {
        const key = (b.textContent || '').replace(/\s+/g, '')
        if (!key) continue
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(b)
      }
      groups.forEach((list, key) => {
        if (list.length < 2) return
        list.forEach((b, i) => {
          try {
            b.setAttribute('data-ahig-dup', String(i + 1))
            const hint = key === '上下文'
              ? '上下文（来源 ' + (i === 0 ? 'dsh-context' : 'billion-context') + '）'
              : key + '（第 ' + (i + 1) + ' 个）'
            if (!b.getAttribute('title')) b.setAttribute('title', hint)
          } catch {}
        })
      })
    }

    function clearDuplicates(btns) {
      for (const b of btns || []) {
        try {
          b.removeAttribute('data-ahig-dup')
          const t = b.getAttribute('title') || ''
          if (t.indexOf('（来源 ') >= 0 || t.indexOf('（第 ') >= 0) b.removeAttribute('title')
        } catch {}
      }
    }

    function paintTabs(list, btns, spec, forceSegW, truncate) {
      const selected = Math.max(0, btns.findIndex((b) => b.getAttribute('aria-selected') === 'true'))
      // 显式等宽：段宽取「最宽的自然宽」。靠 flex:1 1 0 分配在 max-content 轨道里没有可分配
      // 空间，长标签（如「Effort 轨迹」）会把邻段挤扁、文字互相压——真机上就是这个毛病。
      let maxNat = 0
      for (const b of btns) maxNat = Math.max(maxNat, tabNatWidth(b, spec))
      const segW = forceSegW ? Math.max(SEG_TRUNC_MIN, Math.floor(forceSegW)) : Math.max(SEG_MIN_SEG, maxNat)
      const st = list && list.style
      if (st) {
        st.setProperty('display', 'inline-flex')
        st.setProperty('box-sizing', 'border-box')
        st.setProperty('align-items', 'center')
        st.setProperty('position', 'relative')
        st.setProperty('isolation', 'isolate')
        st.setProperty('gap', '0px')
        st.setProperty('padding', spec.inset + 'px')
        st.setProperty('align-self', 'center')
        st.setProperty('margin-bottom', SEG_GAP + 'px')
        st.setProperty('flex', '0 0 auto')
        st.setProperty('flex-wrap', 'nowrap')
        st.setProperty('border-radius', spec.radius)
        st.setProperty('background', 'var(--dsw-alias-bg-module-platform)')
        st.setProperty('width', 'max-content')
        st.setProperty('max-width', 'none')
        st.setProperty('--ahig-seg-n', String(btns.length))
        st.setProperty('--ahig-seg-i', String(selected))
        st.setProperty('--ahig-seg-inset', spec.inset + 'px')
      }
      for (const b of btns) {
        const bs = b.style
        if (!bs) continue
        bs.setProperty('display', 'inline-flex')
        bs.setProperty('align-items', 'center')
        bs.setProperty('justify-content', 'center')
        bs.setProperty('box-sizing', 'border-box')
        bs.setProperty('height', spec.h + 'px')
        bs.setProperty('min-height', spec.h + 'px')
        // flex:1 1 0 + 轨道 max-content ＝「每段取自然宽的等分」，与宿主 SegmentedTabs
        // 和设计稿走的是同一条布局路径（写死像素宽会得到“最宽文字+24”，整条胖一圈）。
        bs.setProperty('width', segW + 'px')
        bs.setProperty('min-width', segW + 'px')
        bs.setProperty('padding', '0 ' + (spec.pad || SEG_PAD) + 'px')
        // 宿主 .tab 为了扩大点击区写了 `margin:-10px -10px 0`（命中区左右各外扩 10px、
        // 上边还有 -10px）：不清掉的话每段的实际占位是「文字+24-20」、行高是「34-10」，
        // 于是轨道宽 188、高 32，标签互相压在一起——真机上就是这副样子。
        bs.setProperty('margin', '0px')
        bs.setProperty('border', '0px')
        bs.setProperty('flex', '0 0 auto')
        bs.setProperty('white-space', 'nowrap')
        bs.setProperty('border-radius', 'var(--dsw-radius-md, 12px)')
        bs.setProperty('background', 'transparent')
        bs.setProperty('font-size', spec.font + 'px')
        bs.setProperty('line-height', '20px')
        bs.setProperty('color', 'var(--dsw-alias-label-secondary)')
        bs.setProperty('transition', 'color 180ms ease')
        bs.setProperty('position', 'relative')
        bs.setProperty('z-index', '1')
      }
      markDuplicates(btns)
      // 控件与文字绑定：轨道宽度与滑轨矩形都取实测值，而不是按 n 等分的算术值。
      // 宿主可能在下一帧替换按钮节点（React 重渲染），那时我们先前的内联宽度就没了，
      // 等分值会与真实按钮错位——这里量一次就能自愈。
      if (list && list.getBoundingClientRect && btns.length) {
        const lr = list.getBoundingClientRect()
        let sum = 0
        for (const b of btns) sum += b.getBoundingClientRect().width
        const total = Math.round(sum + spec.inset * 2)
        // 轨道宽就交给 max-content（= 各段之和 + 两侧 inset），这里只做一致性回读
        const sel = btns[Math.min(selected, btns.length - 1)]
        if (sel && sel.getBoundingClientRect) {
          const sr = sel.getBoundingClientRect()
          const x = Math.max(0, sr.left - lr.left - spec.inset)
          if (list.style) {
            list.style.setProperty('--ahig-seg-x', (Math.round(x * 100) / 100) + 'px')
            list.style.setProperty('--ahig-seg-w', (Math.round(sr.width * 100) / 100) + 'px')
          }
        }
        void total
      }
      if (list && list.setAttribute) {
        list.setAttribute(TABS_ON, '1')
        list.setAttribute('data-ahig-tabs-size', spec.name || 'md')
        if (truncate) list.setAttribute('data-ahig-tabs-fit', 'truncate')
        else list.removeAttribute('data-ahig-tabs-fit')
      }
    }

    function unpaintTabs(list, btns) {
      if (list && list.removeAttribute) {
        list.removeAttribute(TABS_ON)
        list.removeAttribute('data-ahig-tabs-size')
        list.removeAttribute('data-ahig-tabs-fit')
      }
      if (list && list.style) for (const k of TABS_TRACK_PROPS) list.style.removeProperty(k)
      for (const b of btns || []) {
        if (!b.style) continue
        for (const k of TABS_BTN_PROPS) b.style.removeProperty(k)
      }
      clearDuplicates(btns)
    }

    function tabSig(btns) {
      let s = btns.length + '#' + btns.findIndex((b) => b.getAttribute('aria-selected') === 'true')
      for (const b of btns) s += '|' + String(b.textContent || '').trim()
      return s
    }

    let tabsTimerId = 0
    function scheduleTabs(ms) {
      try {
        if (tabsTimerId) clearTimeout(tabsTimerId)
        tabsTimerId = setTimeout(() => {
          tabsTimerId = 0
          syncTabs()
        }, ms || 0)
      } catch {}
    }

    function onTabsResize() {
      rt.tabsDirty = true
      iconWidthCache = new WeakMap()
      textWCache.clear()
      scheduleTabs(120)
    }

    function syncTabs() {
      try {
        if (typeof document === 'undefined') return
        const list = tabsList()
        if (!list) return
        // 宿主可能在会话中途新增/移除视图标签（例如某个插件按需注册），
        // 轨道与段宽必须跟着重算；observer 挂的节点被 React 换掉时自动改挂。
        if (rt.tabsObs && rt.tabsListAt !== list) {
          try {
            rt.tabsObs.disconnect()
            rt.tabsObs.observe(list, { childList: true })
            rt.tabsListAt = list
          } catch {}
        }
        const btns = tabsBtns(list)
        if (!prefs.chrome || btns.length < 2) {
          unpaintTabs(list, btns)
          return
        }
        // 签名短路：段数 / 选中项 / 文案 / 当前档位都没变、且已画过，就一次测量都不做
        const sig = tabSig(btns) + '#' + (list.getAttribute('data-ahig-tabs-size') || '')
        if (!rt.tabsDirty && sig === rt.tabsSig && list.getAttribute(TABS_ON)) {
          rt.tabsSig = sig
          return
        }
        rt.tabsSig = sig
        rt.tabsDirty = false
        // 列表在折叠/隐藏时所有矩形都是 0，这时算出来的段宽没有意义，
        // 直接画会把滑轨宽度写成 0（叠出「有轨道没滑轨 + 宿主下划线还在」的怪状态）。
        // 先跳过，下一帧再量。
        if (!list.getBoundingClientRect().width) {
          rt.tabsRetry = true
          return
        }
        const room = tabsRoom(list)
        /* 先量后画：md 放得下用 md，放不下退 sm，再放不下整条退回宿主下划线样式。 */
        if (room > 0) {
          // 段数越多越先跳小档：5 段以内优先 md，6–7 段从 sm 起，8 段以上直接 xs
          const n = btns.length
          const start = n >= 8 ? 2 : n >= 6 ? 1 : 0
          for (let i = start; i < SEG_LADDER.length; i += 1) {
            const spec = SEG_LADDER[i]
            if (tabsNeed(btns, spec) > room - 8) continue
            paintTabs(list, btns, spec)
            // 估算可能偏小（图标/字体回退），画完必须回读实测宽度：
            // 一旦溢出就当作这一档不成立，继续降档；全部不行就退回宿主样式。
            let painted = 0
            try {
              painted = list.getBoundingClientRect().width
            } catch {}
            if (painted && painted > room + 4) continue
            return
          }
          // 三档都装不下：不再直接退回宿主下划线，而是压成「room 内等宽」并让标签省略号。
          // 这样分段控件在任何段数下都留得住，长标签（如「Effort 轨迹」）自己截断。
          const cnt = btns.length
          const spec = SEG_XS
          const avail = room - 2 * spec.inset - 8
          const fitSeg = avail / cnt
          if (fitSeg >= SEG_TRUNC_MIN) {
            paintTabs(list, btns, spec, fitSeg, true)
            let painted = 0
            try {
              painted = list.getBoundingClientRect().width
            } catch {}
            if (!painted || painted <= room + 4) return
          }
        }
        unpaintTabs(list, btns)
      } catch (e) {
        /* 静默降级：画不出来就保持宿主原样 */
      }
    }

    function startTabs() {
      stopTabs()
      syncTabs()
      // 中文字体通常是后加载的：首帧用回退字体量出来的字宽偏小，字体就绪后要重算一次
      try {
        if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
          document.fonts.ready.then(() => syncTabs())
        }
      } catch {}
      try {
        // 安全网：签名没变时这里只做一次极轻的签名比较（<0.3ms），不再每轮重排测量
        rt.tabsTimer = setInterval(() => {
          rt.tabsDirty = true
          scheduleTabs(0)
        }, 5000)
      } catch {}
      try {
        const list = tabsList()
        if (list && typeof MutationObserver === 'function') {
          if (rt.tabsObs) rt.tabsObs.disconnect()
          rt.tabsObs = new MutationObserver(() => scheduleTabs(120))
          // subtree + characterData：标签文案变化也能立刻发现（比原来的 900ms 轮询更快）
          rt.tabsObs.observe(list, { childList: true, subtree: true, characterData: true })
          rt.tabsListAt = list
        }
      } catch {}
      try {
        const list = tabsList()
        if (typeof ResizeObserver === 'function') {
          if (rt.tabsRO) rt.tabsRO.disconnect()
          rt.tabsRO = new ResizeObserver(onTabsResize)
          if (list) rt.tabsRO.observe(list)
          if (list && list.parentElement) rt.tabsRO.observe(list.parentElement)
        }
      } catch {}
      try {
        rt.tabsClick = () => scheduleTabs(0)
        document.addEventListener('click', rt.tabsClick, true)
        // resize 交给 ResizeObserver：拖窗口时不必每帧重算全部分段
        rt.tabsBound = true
      } catch {}
    }

    function stopTabs() {
      try {
        if (rt.tabsTimer) clearInterval(rt.tabsTimer)
      } catch {}
      rt.tabsTimer = 0
      try {
        if (rt.tabsObs) rt.tabsObs.disconnect()
      } catch {}
      rt.tabsObs = null
      rt.tabsListAt = null
      try {
        if (rt.tabsRO) rt.tabsRO.disconnect()
      } catch {}
      rt.tabsRO = null
      try {
        if (tabsTimerId) clearTimeout(tabsTimerId)
      } catch {}
      tabsTimerId = 0
      if (rt.tabsBound) {
        try {
          if (rt.tabsClick) document.removeEventListener('click', rt.tabsClick, true)
        } catch {}
        rt.tabsClick = null
        rt.tabsBound = false
      }
      const list = tabsList()
      if (list) unpaintTabs(list, tabsBtns(list))
    }
    // #endregion

    function syncAttrs() {
      const el = document.documentElement
      el.setAttribute('data-ahig', '1')
      el.setAttribute('data-ahig-statusbar', prefs.statusBar ? '1' : '0')
      el.setAttribute('data-ahig-motion', prefs.reducedMotion ? '1' : '0')
      el.setAttribute('data-ahig-squircle', prefs.squircle ? '1' : '0')
      el.setAttribute('data-ahig-material', prefs.material ? '1' : '0')
      el.setAttribute('data-ahig-radius', prefs.radius ? '1' : '0')
      el.setAttribute('data-ahig-rhythm', prefs.rhythm ? '1' : '0')
      el.setAttribute('data-ahig-chrome', prefs.chrome ? '1' : '0')
      el.setAttribute('data-ahig-measure', prefs.measure ? '1' : '0')
      el.setAttribute('data-ahig-chips', prefs.chips ? '1' : '0')
      el.setAttribute('data-ahig-dwmc', prefs.dwmcChip ? '1' : '0')
      el.setAttribute('data-ahig-inputmotion', prefs.inputMotion ? '1' : '0')
      el.setAttribute('data-ahig-thinking', prefs.thinkingMotion ? '1' : '0')
      el.setAttribute('data-ahig-sidebar', prefs.sidebar ? '1' : '0')
      el.setAttribute('data-ahig-transition', prefs.transition ? '1' : '0')
      el.setAttribute('data-ahig-drag', prefs.drag ? '1' : '0')
    }

    function applyPrefs() {
      syncAttrs()
      applyTokenLayers()
      // 触发器只在需要时才挂：关掉开关就连监听一起撤掉，不留常驻开销
      if (prefs.transition) startTransitionObserver()
      else stopTransitionObserver()
      if (prefs.drag) startDragDecor()
      else stopDragDecor()
      if (prefs.chrome) startTabs()
      else stopTabs()
      if (prefs.designChip) startDesignChip()
      else stopDesignChip()
      if (prefs.chips) startTwoline()
      else stopTwoline()
      if (prefs.inputMotion) startInputMotion()
      else stopInputMotion()
      if (prefs.inputMotion && !inputMotionAllowed()) snapAllInputMotion()
      if (prefs.thinkingMotion) startThinkingMotion()
      else stopThinkingMotion()
    }
    // #endregion

    // #region 设计模式开关的搬运
    // ---------------------------------------------------------------------
    // canvas-workbench 把「● 设计模式 关」注册进 conversation.input.dock（一行居中的
    // flex），而「识图」在 .row 里的 [data-slot="conversation.input.model"]。两个容器
    // 是分开的，CSS 的 order 跨不过去，所以只能搬。
    //
    // 搬法选了「藏原件 + 放代理」，不是「直接挪节点」：直接挪会让 canvas-workbench
    // 的 React 父容器在一次重渲染时找不到自己的子节点（切到开状态还要多插一个比例
    // 芯片），那是它源码里的顺序依赖；藏原件则 React 全无感知，撤掉属性即复原。
    // ---------------------------------------------------------------------
    const DESIGN_SRC = 'button.dsh-canvas-mode'
    const DESIGN_SRC_ANY = '[class*="dsh-canvas-mode"]'
    const DESIGN_TARGET = '[data-slot="conversation.input.model"]'
    const DESIGN_HIDDEN = 'data-ahig-design-hidden'
    const DESIGN_DIAG_KEY = 'dsh-apple-hig:design-diag'

    function designSource() {
      try {
        return document.querySelector(DESIGN_SRC) || document.querySelector(DESIGN_SRC_ANY)
      } catch {
        return null
      }
    }

    /**
     * 落点候选。**「识图」按钮优先**：用户要的是「放在识图左边」，而
     * [data-slot="conversation.input.model"] 里装的是模型选择器——识图是它左边
     * 的另一个控件，插在插槽前会落到「识图」右边，看着就像没动。
     * 顺序：识图按钮 → 模型插槽 → 右侧控件组；三条都落空就不动手。
     */
    function designHost() {
      try {
        for (const btn of document.querySelectorAll('button')) {
          if ((btn.textContent || '').replace(/\s+/g, '') === '识图' && btn.parentElement) {
            return { target: btn, parent: btn.parentElement, mode: 'vision' }
          }
        }
        const bySlot = document.querySelector(DESIGN_TARGET)
        if (bySlot && bySlot.parentElement) {
          return { target: bySlot, parent: bySlot.parentElement, mode: 'slot' }
        }
        const controls = document.querySelector('[class*="standardControls"]')
        if (controls && controls.firstElementChild) {
          return { target: controls.firstElementChild, parent: controls, mode: 'controls' }
        }
        return null
      } catch {
        return null
      }
    }

    function rectOf(el) {
      try {
        const r = el.getBoundingClientRect()
        return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]
      } catch {
        return null
      }
    }

    let designDiagAt = 0

    // 把看到的 DOM 状况落到 localStorage：重启后可以直接离线读 leveldb，
    // 不必再让用户开控制台（桌面端没有 CDP）。
    function designDiag(src, host, chip, err) {
      const now = Date.now()
      if (!err && now - designDiagAt < 2000) return
      designDiagAt = now
      try {
        const vision = Array.prototype.find.call(
          document.querySelectorAll('button'),
          (b) => (b.textContent || '').replace(/\s+/g, '') === '识图',
        )
        localStorage.setItem(
          DESIGN_DIAG_KEY,
          JSON.stringify({
            t: new Date().toISOString(),
            v: VERSION,
            src: !!src,
            srcCls: src ? String(src.className) : '',
            host: !!host,
            mode: host ? host.mode : '',
            chip: !!chip,
            err: err ? String((err && err.message) || err) : '',
            slots: document.querySelectorAll('[data-slot]').length,
            hasModelSlot: !!document.querySelector(DESIGN_TARGET),
            vision: !!vision,
            srcHidden: !!(src && src.hasAttribute(DESIGN_HIDDEN)),
            srcRect: src ? rectOf(src) : null,
            chipRect: chip ? rectOf(chip) : null,
            anchorRect: host ? rectOf(host.target) : null,
          }),
        )
      } catch {
        /* ignore */
      }
    }

    function designState(src) {
      try {
        return src.classList.contains('dsh-canvas-mode-on')
      } catch {
        return false
      }
    }

    function paintDesignChip(chip, src) {
      const on = designState(src)
      chip.setAttribute('data-on', on ? '1' : '0')
      chip.setAttribute('aria-pressed', on ? 'true' : 'false')
      chip.setAttribute('title', on ? '设计模式：开' : '设计模式：关')
      const state = chip.querySelector('.ahig-design-state')
      if (state) state.textContent = on ? '开' : '关'
    }

    function buildDesignChip(src) {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'ahig-design-chip'
      chip.setAttribute('data-ahig-design', '1')
      const dot = document.createElement('span')
      dot.className = 'ahig-design-dot'
      // 只留圆点：这排控件已经很挤（设计模式 + 识图 + 模型 + 环 + 麦克风 + 发送），
      // 文字移到 title / aria-label，视觉上靠颜色表达开关状态。
      chip.append(dot)
      chip.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const source = designSource()
        if (!source) return
        try {
          source.click()
        } catch (error) {
          warn('转调设计模式失败', error)
        }
        // 点击后宿主会立刻重渲染，隔一帧再同步状态
        setTimeout(syncDesignChip, 60)
      })
      paintDesignChip(chip, src)
      return chip
    }

    function syncDesignChip() {
      if (!prefs.designChip) return
      try {
        const src = designSource()
        if (!src) {
          // 画布工作台被关掉/还没挂上：只清掉我们的痕迹，**不能清定时器**。
          // 早先这里调的是 stopDesignChip()，会把 900ms 轮询一并清掉：
          // 启动瞬间 composer 还没挂载（src=null）就永久停摆，所以表现为
          // 「重启后回到原位」和「过一会儿自己回去」。清理与停表必须分开。
          designDiag(null, null, null, null)
          cleanupDesignChip()
          return
        }
        // 先确认落点、再藏原件：反过来的话，落点找不到时开关会凭空消失
        const host = designHost()
        if (!host) {
          // 没有落点：把代理按钮收掉、原件放回来，别留一个孤儿按钮或一个消失的开关
          designDiag(src, null, null, null)
          cleanupDesignChip()
          return
        }
        src.setAttribute(DESIGN_HIDDEN, '1')
        let chip = host.parent.querySelector('[data-ahig-design="1"]')
        const srcSwapped = rt.designSrc !== src
        if (!chip || !chip.isConnected || srcSwapped) {
          if (chip && chip.isConnected) chip.remove()
          chip = buildDesignChip(src)
          host.parent.insertBefore(chip, host.target)
          rt.designChip = chip
          rt.designSrc = src
        } else {
          paintDesignChip(chip, src)
        }
        designDiag(src, host, chip, null)
      } catch (error) {
        designDiag(null, null, null, error)
        warn('设计模式搬运失败', error)
      }
    }

    function startDesignChip() {
      // 幂等：applyPrefs 可能被反复调用（改设置、切会话），别把定时器堆成一串
      if (rt.designTimer) {
        syncDesignChip()
        return
      }
      syncDesignChip()
      // 会话切换、发消息、展开画布都会重排这排控件，轮询比 MutationObserver 便宜
      rt.designTimer = setInterval(syncDesignChip, 900)
    }

    /** 只清 DOM 痕迹（代理按钮 + 被藏起来的原件），保留轮询。 */
    function cleanupDesignChip() {
      if (rt.designChip && rt.designChip.isConnected) rt.designChip.remove()
      rt.designChip = null
      if (rt.designSrc) {
        try {
          rt.designSrc.removeAttribute(DESIGN_HIDDEN)
        } catch {
          /* ignore */
        }
      }
      rt.designSrc = null
      try {
        for (const el of document.querySelectorAll('[' + DESIGN_HIDDEN + ']')) el.removeAttribute(DESIGN_HIDDEN)
        for (const el of document.querySelectorAll('[data-ahig-design="1"]')) el.remove()
      } catch {
        /* ignore */
      }
    }

    /** 关掉整条功能：先清 DOM，再停轮询。 */
    function stopDesignChip() {
      if (rt.designTimer) {
        clearInterval(rt.designTimer)
        rt.designTimer = 0
      }
      cleanupDesignChip()
    }
    // #endregion

    // #region 切换动画的触发器
    // ---------------------------------------------------------------------
    // 侧栏收起/展开纯 CSS 就够（frame 的 grid-template-columns 在变）。
    // 「点侧栏里的会话 → 主区换内容」不换 DOM 节点，只把 [data-conversation-session]
    // 的属性值换掉，CSS 选择器感知不到值变化，所以那一下需要 JS 打标。
    //
    // 只监听这一个属性（attributeFilter），不监听 childList：对话流式输出每帧都在
    // 增删文本节点，监听子树会变成常驻开销 —— 这台机器当初查过空闲 CPU 占用。
    // ---------------------------------------------------------------------
    const ENTER_ATTR = 'data-ahig-enter'
    const ENTER_MS = 320
    let enterTimer = 0

    function playEnter(el) {
      if (!el || el.isConnected === false) return
      try {
        // 先摘再挂 + 一次布局查询，同名 keyframes 才能重放（连点两个会话也生效）
        el.removeAttribute(ENTER_ATTR)
        void el.offsetWidth
        el.setAttribute(ENTER_ATTR, '1')
      } catch {
        /* ignore */
      }
      clearTimeout(enterTimer)
      enterTimer = setTimeout(() => {
        try {
          el.removeAttribute(ENTER_ATTR)
        } catch {
          /* ignore */
        }
      }, ENTER_MS)
    }

    function startTransitionObserver() {
      stopTransitionObserver()
      if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return
      try {
        rt.enterObserver = new MutationObserver((records) => {
          for (const record of records) {
            if (record.type !== 'attributes') continue
            if (record.attributeName !== 'data-conversation-session') continue
            const target = record.target
            if (!target || typeof target.hasAttribute !== 'function') continue
            if (!target.hasAttribute('data-conversation-content')) continue
            playEnter(target)
          }
        })
        rt.enterObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-conversation-session'],
          subtree: true,
        })
      } catch {
        /* ignore */
      }
    }

    function stopTransitionObserver() {
      try {
        if (rt.enterObserver) rt.enterObserver.disconnect()
      } catch {
        /* ignore */
      }
      rt.enterObserver = null
      clearTimeout(enterTimer)
    }
    // #endregion

    // #region 设置页
    // 设置页的视觉规格：对齐宿主设置面板——分组标签 + 圆角分组容器 + 0.5px 发丝分隔 +
    // 44px 行高 + 15/13/11 三级字号。颜色一律走 --dsw-alias-* 语义色，
    // 不再用 opacity 降级（那会把对比度交给底色，浅色主题下直接不达标）。
    const ui = {
      page: {
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        padding: '2px 0 10px',
        fontSize: 13,
        lineHeight: '18px',
        color: 'var(--dsw-alias-label-primary)',
      },
      header: { display: 'flex', flexDirection: 'column', gap: 3 },
      h2: {
        margin: 0,
        fontSize: 15,
        lineHeight: '20px',
        fontWeight: 600,
        color: 'var(--dsw-alias-label-primary)',
      },
      sub: { margin: 0, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)' },
      group: { display: 'flex', flexDirection: 'column', gap: 6 },
      groupLabel: {
        paddingLeft: 12,
        fontSize: 11,
        lineHeight: '14px',
        fontWeight: 600,
        letterSpacing: '.02em',
        color: 'var(--dsw-alias-label-tertiary)',
      },
      list: {
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))',
        borderRadius: 10,
        overflow: 'hidden',
      },
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        minHeight: 44,
        boxSizing: 'border-box',
        padding: '7px 12px',
        borderTop: '0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2))',
      },
      rowFirst: { borderTop: 0 },
      rowText: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, flex: '1 1 auto' },
      rowName: { fontSize: 13, lineHeight: '18px', color: 'var(--dsw-alias-label-primary)' },
      rowHint: {
        fontSize: 11,
        lineHeight: '15px',
        color: 'var(--dsw-alias-label-tertiary)',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      btn: {
        font: 'inherit',
        fontSize: 12,
        lineHeight: '16px',
        height: 28,
        padding: '0 12px',
        borderRadius: 7,
        border: '0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.32))',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1))',
        color: 'var(--dsw-alias-label-primary)',
        cursor: 'pointer',
      },
      mono: {
        fontFamily: 'ui-monospace,Consolas,monospace',
        fontSize: 11,
        lineHeight: '16px',
        color: 'var(--dsw-alias-label-tertiary)',
      },
    }

    /** 一行：左文案（标题 + 可选一行说明）+ 右控件。分隔线只在行与行之间。 */
    function Row(props) {
      return h(
        'div',
        { style: props.first ? { ...ui.row, ...ui.rowFirst } : ui.row },
        h(
          'span',
          { style: ui.rowText },
          h('span', { style: ui.rowName }, props.name),
          props.hint
            ? h('span', { style: ui.rowHint, title: props.title || props.hint }, props.hint)
            : null,
        ),
        props.children,
      )
    }

    /** 开关：38×22 轨道 + 18 圆点（HIG 桌面尺寸），关态用填充色而不是描边。 */
    function Switch(props) {
      const on = Boolean(props.checked)
      return h(
        'label',
        {
          style: {
            position: 'relative',
            display: 'inline-flex',
            flex: '0 0 auto',
            width: 38,
            height: 22,
            cursor: 'pointer',
          },
        },
        h('input', {
          type: 'checkbox',
          role: 'switch',
          'aria-checked': on ? 'true' : 'false',
          'aria-label': props.label,
          checked: on,
          onChange: props.onChange,
          style: {
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            margin: 0,
            opacity: 0,
            cursor: 'inherit',
          },
        }),
        h('span', {
          'aria-hidden': 'true',
          style: {
            position: 'absolute',
            inset: 0,
            borderRadius: 11,
            pointerEvents: 'none',
            background: on
              ? 'var(--dsw-alias-state-business-primary, #4176E6)'
              : 'var(--dsw-alias-fill-secondary, rgba(127,127,127,.34))',
            transition: 'background .16s ease',
          },
        }),
        h('span', {
          'aria-hidden': 'true',
          style: {
            position: 'absolute',
            top: 2,
            left: on ? 18 : 2,
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: '#fff',
            pointerEvents: 'none',
            boxShadow: '0 1px 2px rgba(0,0,0,.28)',
            transition: 'left .16s cubic-bezier(.32,.72,0,1)',
          },
        }),
      )
    }

    /** 分段控件：与顶栏视图标签同一套规格（inset 2 / 高 26 / 选中 600 / 滑轨跟随）。 */
    function Segmented(props) {
      const n = Math.max(1, props.options.length)
      const idx = Math.max(
        0,
        props.options.findIndex((o) => o.id === props.value),
      )
      return h(
        'div',
        {
          role: 'radiogroup',
          'aria-label': props.label,
          style: {
            position: 'relative',
            display: 'inline-grid',
            flex: '0 0 auto',
            gridTemplateColumns: 'repeat(' + n + ', minmax(56px, 1fr))',
            alignItems: 'center',
            padding: 2,
            borderRadius: 9,
            background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.14))',
            isolation: 'isolate',
          },
        },
        h('span', {
          'aria-hidden': 'true',
          style: {
            position: 'absolute',
            top: 2,
            bottom: 2,
            left: 2,
            width: 'calc((100% - 4px) / ' + n + ')',
            transform: 'translateX(calc(' + idx + ' * 100%))',
            borderRadius: 7,
            boxSizing: 'border-box',
            pointerEvents: 'none',
            border: '0.5px solid var(--dsw-alias-border-l3, rgba(127,127,127,.32))',
            background: 'var(--dsw-ahig-seg-pill, var(--dsw-alias-bg-layer-3, rgba(127,127,127,.2)))',
            transition: 'transform .18s cubic-bezier(.32,.72,0,1)',
          },
        }),
        ...props.options.map((o) =>
          h(
            'label',
            {
              key: String(o.id),
              style: {
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: 26,
                padding: '0 8px',
                borderRadius: 7,
                cursor: 'pointer',
                fontSize: 12,
                lineHeight: '16px',
                whiteSpace: 'nowrap',
                color:
                  o.id === props.value
                    ? 'var(--dsw-alias-label-primary)'
                    : 'var(--dsw-alias-label-secondary)',
                fontWeight: o.id === props.value ? 600 : 400,
              },
            },
            h('input', {
              type: 'radio',
              name: props.name,
              checked: o.id === props.value,
              onChange: () => props.onChange(o.id),
              style: {
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                margin: 0,
                opacity: 0,
                cursor: 'inherit',
              },
            }),
            h('span', null, o.label),
          ),
        ),
      )
    }

    /** 渐进披露：默认收起，点开才铺细节（HIG：默认界面只放常用项）。 */
    function Disclosure(props) {
      const [open, setOpen] = useState(false)
      return h(
        'div',
        { style: ui.list },
        h(
          'button',
          {
            type: 'button',
            'aria-expanded': open ? 'true' : 'false',
            onClick: () => setOpen(!open),
            style: {
              ...ui.row,
              ...ui.rowFirst,
              width: '100%',
              background: 'none',
              border: 0,
              font: 'inherit',
              color: 'inherit',
              textAlign: 'left',
              cursor: 'pointer',
            },
          },
          h('span', { style: ui.rowText }, h('span', { style: ui.rowName }, props.name)),
          h(
            'span',
            {
              'aria-hidden': 'true',
              style: {
                flex: '0 0 auto',
                fontSize: 10,
                lineHeight: '14px',
                color: 'var(--dsw-alias-label-tertiary)',
                transform: open ? 'rotate(90deg)' : 'none',
                transition: 'transform .16s ease',
              },
            },
            '▶',
          ),
        ),
        open
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6, padding: '2px 12px 12px' } },
              props.children,
            )
          : null,
      )
    }

    /** 「为什么」只留第一句，完整说明挂 title（原来整段铺在页面上，扫读不动）。 */
    function shortWhy(text) {
      const s = String(text || '').trim()
      const cut = s.split(/[。；;]/)[0] || s
      return cut.length > 42 ? cut.slice(0, 41) + '…' : cut
    }

    /** 分段控件的标签要短：去掉括号里的限定词。 */
    function shortLabel(text) {
      return String(text || '')
        .replace(/（[^）]*）/g, '')
        .replace(/\s+$/, '')
    }

    const PREF_GROUPS = [
      { title: '布局与间距', keys: ['chrome', 'measure', 'rhythm', 'sidebar', 'chips', 'dwmcChip', 'statusBar'] },
      { title: '材质与形状', keys: ['material', 'radius', 'squircle'] },
      { title: '动效', keys: ['inputMotion', 'thinkingMotion', 'transition', 'drag', 'dragCard', 'reducedMotion'] },
      { title: '排版与颜色', keys: ['brandFont', 'textContrast', 'focusRing'] },
    ]

    const TOGGLES = [
      {
        key: 'thinkingMotion',
        label: '思考流逐字动画（看得见）',
        why: '模型「深度思考」正在输出时，每个新出现的字轻轻上移淡入，像一个个流出来；已出现的字不动，中文按字、英文按整词断行。只在思考中（running）启用，思考结束或收起即复原；系统「减少动态效果」时自动关。关掉即恢复直接显示',
      },
      {
        key: 'inputMotion',
        label: '输入框收展动画（看得见）',
        why: '输入、换行、自动折行、粘贴或删除时，编辑区只给高度做缓动（长高 200ms / 压缩 160ms，Apple 减速曲线）；卡底与左右控件不动，首次加载与窗口缩放不动，系统「减少动态效果」时自动关。关掉即恢复瞬时',
      },
      {
        key: 'designChip',
        label: '设计模式开关挪到识图左侧（看得见）',
        why: 'canvas-workbench 把「● 设计模式」注册在 conversation.input.dock（独占一行居中），与「识图」所在的 .row 不是同一个 flex 容器，order 跨不过去；这里藏原件、在模型槽前放一个同款代理按钮，点击转调原按钮。关掉即复原。',
      },
      {
        key: 'drag',
        label: '拖拽时的视觉反馈',
        why: '会话树拖拽全部由宿主完成（拖影、落点线、顺序提交都在 workspace bundle 里）；本插件只把源行压到 45% 不透明、给宿主生成的拖影补一层圆角与阴影。关掉即完全回到宿主原生表现',
      },
      {
        key: 'dragCard',
        label: '浮卡跟手（实验）',
        why: '把宿主的位图拖影换成透明图，另画一张 fixed 卡片跟着指针走，源行同时压暗。比默认态多接管一步 setDragImage（在宿主的调用之后覆盖），仍不改顺序、不拦事件；关掉即回到宿主拖影 + 圆角阴影',
      },
      {
        key: 'transition',
        label: '切换动画（看得见）',
        why: '侧栏收起/展开：宿主本来就有 0.3s 的 grid-template-columns 过渡，但缓动是通用 ease-in-out，中段发木；换成 .34s 的减速曲线并在拖动时禁用。切换会话：主区内容淡入 + 上移 6px（0.22s），只在 [data-conversation-session] 变化那一下触发',
      },
      {
        key: 'sidebar',
        label: '侧栏行高与命中区（看得见）',
        why: '侧栏四档行高 32/34/36/36px 统一到 34px；时间戳 10→11px 且等宽数字；行内动作命中区 16→24px；选中态与悬停分开（原来同色）；用量卡分隔线 1px→0.5px',
      },
      {
        key: 'chips',
        label: '控件行统一 + 两行时右侧竖排（看得见）',
        why: '输入卡下面那排芯片来自四个插件：古籍 28px 方框、记忆 24px 无框、专家纯文字 → 统一 26px / radius-sm / 12px / 0.5px 描边，状态色不动；输入区换行成两行时，右侧「上下文环 → 麦克风 → 发送」竖成一列，百分比缩到环心，第二行左侧的识图/模型左对齐（v0.10.17）',
      },
      {
        key: 'dwmcChip',
        label: '电脑控制胶囊紧凑（看得见）',
        why: 'dsh-windows-mcp 在输入框左侧放了一颗 118px 宽的「AI 控制电脑」胶囊（独立 6px 圆点 + 3px 光晕）。去掉圆点、改由按钮自身表达状态：开启淡绿底 + 绿图标，异常淡琥珀底 + 琥珀图标，关闭透明底；26px 高、12px 字、约 95px 宽，文字保留。只覆盖 CSS，不改该插件源码',
      },
      {
        key: 'chrome',
        label: '顶栏紧凑 + 分段标签（看得见）',
        why: '标题行 min-height 76→62px；视图标签由下划线式改成 macOS 分段控件（HIG：同级视图切换用 segmented control）',
      },
      {
        key: 'measure',
        label: '阅读宽度对齐（看得见）',
        why: '正文 920px 与输入卡 952px 不同宽 → 统一成 780px 一列，左右边缘对齐（HIG Layout：内容与控件对齐）',
      },
      {
        key: 'material',
        label: '控件材质（看得见）',
        why: '输入卡浮在内容之上：半透明 + 模糊 + 抬升阴影 + 0.5px 描边；侧栏与状态栏补 0.5px 分界线（HIG：区分控件与内容）',
      },
      {
        key: 'radius',
        label: '连续圆角梯度（看得见）',
        why: 'xs/sm/md/lg/xl/panel 4/8/12/16/20/28 → 6/9/13/17/21/22；按钮、菜单、输入卡、弹层都跟着变',
      },
      {
        key: 'rhythm',
        label: '间距节奏（看得见）',
        why: '对话流行距 6→10px、输入卡内间距 12→14px、侧栏内边距 12→14px（HIG：用负空间分组）',
      },
      {
        key: 'focusRing',
        label: '焦点环可见',
        why: 'DSH 把 --dsw-focus-ring-color 定义成 transparent，键盘焦点看不见（WCAG 2.4.7）',
      },
      {
        key: 'textContrast',
        label: '浅色模式文字对比度',
        why: '三级文字 3.71:1、说明文字 2.13:1 → 提到 5.13 / 4.84（WCAG 正文 4.5:1）',
      },
      {
        key: 'brandFont',
        label: '去掉品牌字体 Montserrat',
        why: 'HIG：少用字体族、避免 Light 及以下字重（该字体带一档 Light）',
      },
      {
        key: 'statusBar',
        label: '底部读数行统一',
        why: '输入卡下方那条读数行（实为 [data-composer-dock]：统计药丸 + 费用明细 + 会话费用 + 上下文环）四套来源五种字号 → 统一 12px / 20px 行高 / 次级色 / tabular-nums，费用明细由实心药丸改幽灵按钮',
      },
      {
        key: 'reducedMotion',
        label: '跟随系统「减少动态效果」',
        why: 'HIG：动效要能关；DSH 基座只有 1 处 prefers-reduced-motion',
      },
      {
        key: 'squircle',
        label: '连续圆角（实验）',
        why: '只在支持 corner-shape 的引擎生效，不支持时整段无效',
      },
    ]

    function readThemeInfo() {
      try {
        const theme = rt.theme
        if (!theme || typeof theme.getTheme !== 'function') return null
        const snap = theme.getTheme()
        return {
          active: snap && snap.active,
          preference: snap && snap.preference,
          themes: snap && Array.isArray(snap.themes) ? snap.themes.length : 0,
        }
      } catch {
        return null
      }
    }

    function SettingsPage() {
      const p = usePrefs()
      const info = readThemeInfo()
      const layers = rt.appliedLayers || []
      const byKey = {}
      for (const t of TOGGLES) byKey[t.key] = t
      const fontOpt = FONT_PRESETS.filter((o) => o.id === p.fontPreset)[0] || FONT_PRESETS[0]

      const toggleRow = (key, first) => {
        const t = byKey[key]
        if (!t) return null
        return h(
          Row,
          {
            key: key,
            first: first,
            name: shortLabel(t.label),
            hint: shortWhy(t.why),
            title: t.why,
          },
          h(Switch, {
            checked: Boolean(p[key]),
            label: shortLabel(t.label),
            onChange: () => patch({ [key]: !p[key] }),
          }),
        )
      }

      const section = (group) =>
        h(
          'section',
          { key: group.title, style: ui.group },
          h('div', { style: ui.groupLabel }, group.title),
          h('div', { style: ui.list }, ...group.keys.map((k, i) => toggleRow(k, i === 0))),
        )

      return h(
        'div',
        { 'data-ahig-settings': '1', style: ui.page },

        h(
          'header',
          { style: ui.header },
          h('h2', { style: ui.h2 }, 'Apple 规范'),
          h(
            'p',
            { style: ui.sub },
            '按 HIG 校正 DSH 的外观细节，逐项可关。改完立即生效；插件本体改动需完全退出 DSH 再开。',
          ),
        ),

        ...PREF_GROUPS.map(section),

        h(
          'section',
          { style: ui.group },
          h('div', { style: ui.groupLabel }, '字体'),
          h(
            'div',
            { style: ui.list },
            h(
              Row,
              { first: true, name: '字体族预设', hint: fontOpt.hint, title: fontOpt.hint },
              h(Segmented, {
                name: 'ahig-font-preset',
                label: '字体族预设',
                value: p.fontPreset,
                options: FONT_PRESETS.map((o) => ({ id: o.id, label: shortLabel(o.label) })),
                onChange: (id) => patch({ fontPreset: id }),
              }),
            ),
          ),
        ),

        h(
          'section',
          { style: ui.group },
          h('div', { style: ui.groupLabel }, '诊断' ),
          h(
            Disclosure,
            { name: '状态与日志' },
            h(
              'div',
              { style: ui.mono },
              info
                ? '主题 ' + (info.active || '?') + '（偏好 ' + (info.preference || '?') + '）· token 层 ' + layers.length + ' 个'
                : 'theme 服务不可读（样式层不受影响）',
            ),
            layers.length ? h('div', { style: ui.mono }, layers.join(' · ')) : null,
          ),
        ),

        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 10, paddingTop: 2 } },
          h(
            'button',
            { type: 'button', style: ui.btn, onClick: () => save(defaults()) },
            '恢复默认设置',
          ),
          h('span', { style: ui.mono }, 'v' + VERSION),
        ),
      )
    }

    class SettingsBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      componentDidCatch(error) {
        warn('设置页渲染失败', error)
      }
      render() {
        if (this.state.error) {
          return h(
            'div',
            { style: { ...ui.list, padding: '12px', fontSize: 12 } },
            '设置页渲染失败（' + String(this.state.error && this.state.error.message) + '），插件功能不受影响。',
          )
        }
        return h(SettingsPage)
      }
    }
    // #endregion

    // #region 两行模式：右侧竖列（环 → 麦克风 → 发送）
    // 只在「工具行装不下、trailing 换到第二行」时给这一行打属性；单行时什么都不做。
    // 检测走实测矩形（与宿主 flex-wrap 的结果一致），不猜宽度阈值：
    // 换字体、改字号、多一个芯片都不需要重新调数字。
    // 遍历页面上所有输入卡（通常只有一张；夹具/多实例时也各自独立）
    function twolineRows() {
      const out = []
      try {
        const seen = new Set()
        for (const leftSlot of document.querySelectorAll('[data-composer-card] [data-slot="conversation.input.left"]')) {
          const tools = leftSlot.parentElement
          const row = tools && tools.parentElement
          if (!row || seen.has(row)) continue
          seen.add(row)
          const trailing = [...row.children].find(
            (el) => el !== tools && el.querySelector && el.querySelector('[data-slot="conversation.input.model"]'),
          )
          if (!trailing) continue
          out.push({ row, tools, trailing })
        }
      } catch {
        /* ignore */
      }
      return out
    }

    // v0.10.19：右侧竖排改为常驻。用户说明竖排的目的是腾出横向空间让其它控件尽量保持一行，
    // 空间足够时也保持竖排。因此不再量「是否换行」：只要 chips 开着，就给每张输入卡打
    // [data-ahig-rail="1"]（CSS 负责边栏、分隔线、三个按钮的绝对定位），并把环按钮打点。
    // 遍历页面上所有输入卡（通常只有一张；夹具/多实例时也各自独立）。
    // v0.10.21：给两枚带 logo 的芯片（古籍 / 控制电脑）挑「这一行还剩多少空间」的三档：
    //   full = logo + 文字；text = 只留文字；icon = 只留 logo。
    // 判定不猜阈值：依次把卡片临时切到三档，量 tools 的自然宽度，与 row 的可用内容宽度比较。
    // 整行（tools + gap + trailing）放得下就按 full → text → icon 取最宽的一档；
    // 整行怎么都放不下（宿主会换行）时，看换行后 tools 自己是否放得下，仍取最宽可用档。
    // 临时切换在同一个同步任务里完成，浏览器只在最后写回后才布局绘制，不会闪。
    function syncChipFit(card, parts) {
      try {
        const tools = parts.tools
        const row = parts.row
        const trailing = parts.trailing
        if (!card.querySelector('.dslt-btn, .dwmc-pill')) {
          card.removeAttribute('data-ahig-chipfit')
          return
        }
        const probe = tools.getBoundingClientRect ? tools.getBoundingClientRect() : null
        if (!probe || probe.width <= 0) return
        const widths = {}
        for (const t of ['full', 'text', 'icon']) {
          card.setAttribute('data-ahig-chipfit', t)
          widths[t] = tools.getBoundingClientRect().width
        }
        const rowW = row.getBoundingClientRect ? row.getBoundingClientRect().width : 0
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(row) : null
        const padL = cs ? parseFloat(cs.paddingLeft) || 0 : 0
        const padR = cs ? parseFloat(cs.paddingRight) || 0 : 0
        const gap = cs ? parseFloat(cs.columnGap) || 0 : 0
        const avail = rowW - padL - padR
        const tr = trailing.getBoundingClientRect ? trailing.getBoundingClientRect().width : 0
        const fits = (w) => w + gap + tr <= avail + 0.5
        let chosen = 'icon'
        if (fits(widths.full)) chosen = 'full'
        else if (fits(widths.text)) chosen = 'text'
        else if (fits(widths.icon)) chosen = 'icon'
        else if (widths.full + 0.5 <= avail || widths.full <= avail + 0.5) chosen = 'full'
        else if (widths.text <= avail + 0.5) chosen = 'text'
        card.setAttribute('data-ahig-chipfit', chosen)
      } catch {
        /* ignore */
      }
    }

    // v0.10.22：宽度一变就响应。原来只靠 600ms 轮询 + window resize，
    // 侧栏/右侧面板收展等「不是窗口 resize 的宽度变化」要等到下一次轮询，肉眼就是慢半拍。
    // 现在用 ResizeObserver 盯住每张输入卡：宽度变化 → 下一轮任务 syncTwoline（setTimeout 0 合并同一帧里的多次通知）。
    function scheduleTwolineSync() {
      if (rt.twolineRaf) return
      // 用 setTimeout(0) 而不是 rAF：RO 回调本身已在布局之后，下一轮任务再同步即可；
      // rAF 在后台/窗口被遮挡时会被浏览器降频甚至暂停，宽度变化会拖到恢复可见才响应。
      rt.twolineRaf = setTimeout(() => {
        rt.twolineRaf = 0
        syncTwoline()
      }, 0)
    }

    function observeTwolineCards(rows) {
      if (typeof ResizeObserver === 'undefined') return
      if (!rt.twolineRO) {
        rt.twolineRO = new ResizeObserver(() => {
          scheduleTwolineSync()
        })
        rt.twolineObserved = new Set()
      }
      const seen = new Set()
      for (const parts of rows) {
        const card = parts.row.closest ? parts.row.closest('[data-composer-card]') : null
        const target = card || parts.row
        if (!target || !target.getBoundingClientRect) continue
        seen.add(target)
        if (!rt.twolineObserved.has(target)) {
          rt.twolineObserved.add(target)
          try {
            rt.twolineRO.observe(target)
          } catch {
            /* ignore */
          }
        }
      }
      for (const target of [...rt.twolineObserved]) {
        if (seen.has(target)) continue
        rt.twolineObserved.delete(target)
        try {
          rt.twolineRO.unobserve(target)
        } catch {
          /* ignore */
        }
      }
    }

    function syncTwoline() {
      try {
        const rows = twolineRows()
        observeTwolineCards(rows)
        for (const parts of rows) {
          const card = parts.row.closest ? parts.row.closest('[data-composer-card]') : null
          if (card) {
            card.setAttribute('data-ahig-rail', '1')
            // 单行输入卡（宿主内容 ~98px，紧凑档样式补到 120px）走紧凑竖排；两行卡实测 136px
            const h = card.getBoundingClientRect ? card.getBoundingClientRect().height : 0
            if (h > 0 && h < 124) card.setAttribute('data-ahig-rail-tight', '1')
            else card.removeAttribute('data-ahig-rail-tight')
            syncChipFit(card, parts)
          }
          for (const btn of parts.trailing.querySelectorAll('[data-slot="conversation.input.model"] button')) {
            const text = (btn.textContent || '').replace(/\s+/g, '')
            if (!/^\d+%$/.test(text)) continue
            btn.setAttribute('data-ahig-ring', '1')
          }
        }
      } catch {
        /* ignore */
      }
    }

    function startTwoline() {
      if (rt.twolineTimer) {
        syncTwoline()
        return
      }
      syncTwoline()
      rt.twolineTimer = setInterval(syncTwoline, 600)
      if (!rt.twolineResize && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        rt.twolineResize = () => {
          scheduleTwolineSync()
        }
        window.addEventListener('resize', rt.twolineResize)
      }
    }

    function stopTwoline() {
      if (rt.twolineTimer) {
        clearInterval(rt.twolineTimer)
        rt.twolineTimer = 0
      }
      if (rt.twolineResize && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        try {
          window.removeEventListener('resize', rt.twolineResize)
        } catch {
          /* ignore */
        }
      }
      rt.twolineResize = null
      if (rt.twolineRaf) {
        try {
          clearTimeout(rt.twolineRaf)
        } catch {
          /* ignore */
        }
        rt.twolineRaf = 0
      }
      if (rt.twolineRO) {
        try {
          rt.twolineRO.disconnect()
        } catch {
          /* ignore */
        }
        rt.twolineRO = null
      }
      rt.twolineObserved = null
      try {
        for (const el of document.querySelectorAll('[data-ahig-twoline]')) el.removeAttribute('data-ahig-twoline')
        for (const el of document.querySelectorAll('[data-ahig-rail]')) el.removeAttribute('data-ahig-rail')
        for (const el of document.querySelectorAll('[data-ahig-rail-tight]')) el.removeAttribute('data-ahig-rail-tight')
        for (const el of document.querySelectorAll('[data-ahig-chipfit]')) el.removeAttribute('data-ahig-chipfit')
        for (const el of document.querySelectorAll('[data-ahig-ring]')) el.removeAttribute('data-ahig-ring')
        for (const el of document.querySelectorAll('[data-ahig-ring-wide]')) el.removeAttribute('data-ahig-ring-wide')
      } catch {
        /* ignore */
      }
    }
    // #endregion

    // #region 输入框收展动画（v0.10.26）
    // ---------------------------------------------------------------------
    // 宿主把输入区做成一棵自然高度树：card > scroll(max-height:336; overflow-y:auto)
    // > grow > input[contenteditable]。输入、换行、自动折行、粘贴或删除时 grow 随
    // input 的自动高度在一帧内跳变，卡片因此瞬移。这里只做表现层：
    //   · ResizeObserver 盯住 input（自然高度），在回调里（首帧绘制前）把 grow
    //     拉回上一帧的显示高度，再用 requestAnimationFrame 只动画 grow 的 height；
    //   · 长高 200ms、压缩 160ms，三次贝塞尔 cubic-bezier(0.2, 0, 0, 1)；
    //   · 动画期间临时把 scroll/grow 的 overflow 设为 hidden，避免未到目标高度时
    //     出现滚动条又改变文本宽度；结束清掉所有临时 inline 样式，还宿主 auto；
    //   · 连续输入/退格从中途实际高度重定向，不排队、不跳回起点；
    //   · 首次见到元素只记录不播；系统「减少动态效果」或开关关闭时直接落位；
    //   · 不碰 input 本身的高度/文字/选区，不做逐行 DOM 拆分，IME 与撤销栈不受影响。
    // ---------------------------------------------------------------------
    const INPUT_MOTION_GROW_MS = 200
    const INPUT_MOTION_SHRINK_MS = 160
    const INPUT_MOTION_MAX_FALLBACK = 336

    function motionReduced() {
      try {
        return !!(
          prefs.reducedMotion &&
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      } catch {
        return false
      }
    }

    function inputMotionAllowed() {
      return !!prefs.inputMotion && !motionReduced()
    }

    /** cubic-bezier(0.2, 0, 0, 1) 的 y(x)，x∈[0,1]。二分求参数 t，够稳也够快。 */
    function inputMotionEase(x) {
      const bx = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
      let lo = 0
      let hi = 1
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2
        if (bx(mid, 0.2, 0) < x) lo = mid
        else hi = mid
      }
      return bx((lo + hi) / 2, 0, 1)
    }

    function inputMotionHasClass(el, local) {
      try {
        const cls = typeof el.className === 'string' ? el.className : ''
        return cls.split(/\s+/).some((name) => name === local || name.endsWith('_' + local))
      } catch {
        return false
      }
    }

    function inputMotionParts(card) {
      try {
        if (!card || !card.children) return null
        let scroll = null
        for (const child of card.children) {
          if (inputMotionHasClass(child, 'scroll')) {
            scroll = child
            break
          }
        }
        if (!scroll) return null
        let grow = null
        for (const child of scroll.children || []) {
          if (inputMotionHasClass(child, 'grow')) {
            grow = child
            break
          }
        }
        if (!grow && scroll.querySelector) grow = scroll.querySelector('[class*="_grow"]')
        if (!grow || !grow.querySelector) return null
        const input =
          grow.querySelector('[contenteditable="true"]') ||
          grow.querySelector('[data-composer-input]') ||
          grow.querySelector('[class*="_input"]')
        if (!input) return null
        return { card, scroll, grow, input }
      } catch {
        return null
      }
    }

    /** 目标高度 = input 的自然高度，夹在 scroll 的 max-height（336）以内。 */
    function inputMotionTarget(st) {
      try {
        const h = st.input.getBoundingClientRect ? st.input.getBoundingClientRect().height : 0
        if (!(h > 0)) return 0
        let max = 0
        try {
          const cs = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(st.scroll) : null
          if (cs) max = parseFloat(cs.maxHeight)
        } catch {
          /* ignore */
        }
        if (!(max > 0) || !Number.isFinite(max)) max = INPUT_MOTION_MAX_FALLBACK
        return Math.min(h, max)
      } catch {
        return 0
      }
    }

    function restoreInputMotionStyles(st) {
      try {
        if (st.heightSet) st.grow.style.height = ''
      } catch {
        /* ignore */
      }
      st.heightSet = false
      try {
        if (st.savedGrowOverflow !== null) {
          st.grow.style.overflow = st.savedGrowOverflow
          st.savedGrowOverflow = null
        }
      } catch {
        /* ignore */
      }
      try {
        if (st.savedOverflow !== null) {
          st.scroll.style.overflow = st.savedOverflow
          st.savedOverflow = null
        }
      } catch {
        /* ignore */
      }
      try {
        st.grow.removeAttribute('data-ahig-input-anim')
      } catch {
        /* ignore */
      }
    }

    function cancelInputAnimation(st) {
      if (!st) return
      if (st.raf) {
        try {
          cancelAnimationFrame(st.raf)
        } catch {
          /* ignore */
        }
        st.raf = 0
      }
      st.animating = false
      restoreInputMotionStyles(st)
    }

    function finishInputAnimation(st) {
      st.raf = 0
      st.animating = false
      const settled = st.to
      restoreInputMotionStyles(st)
      st.current = settled
      // 收尾这一帧内容若又变了，从已落位高度继续追，不回到起点。
      try {
        const nat = inputMotionTarget(st)
        if (nat > 0 && Math.abs(nat - st.target) >= 0.5) handleInputMotionChange(st)
        else if (nat > 0) st.target = nat
      } catch {
        /* ignore */
      }
    }

    function startInputAnimation(st, from, to, duration) {
      if (typeof requestAnimationFrame !== 'function') {
        st.current = to
        st.target = to
        restoreInputMotionStyles(st)
        return
      }
      if (st.raf) {
        try {
          cancelAnimationFrame(st.raf)
        } catch {
          /* ignore */
        }
        st.raf = 0
      }
      st.animating = true
      st.from = from
      st.to = to
      st.duration = duration
      st.start = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
      st.current = from
      try {
        if (st.savedGrowOverflow === null) {
          st.savedGrowOverflow = st.grow.style.overflow || ''
          st.grow.style.overflow = 'hidden'
        }
        if (st.savedOverflow === null) {
          st.savedOverflow = st.scroll.style.overflow || ''
          st.scroll.style.overflow = 'hidden'
        }
        st.heightSet = true
        st.grow.style.height = from + 'px'
        st.grow.setAttribute('data-ahig-input-anim', to > from ? 'grow' : 'shrink')
      } catch {
        /* ignore */
      }
      const tick = () => {
        if (!st.animating) return
        const nowMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
        const p = st.duration > 0 ? Math.min(1, Math.max(0, (nowMs - st.start) / st.duration)) : 1
        const h = st.from + (st.to - st.from) * inputMotionEase(p)
        st.current = h
        try {
          st.grow.style.height = h + 'px'
        } catch {
          /* ignore */
        }
        if (p >= 1) {
          finishInputAnimation(st)
          return
        }
        st.raf = requestAnimationFrame(tick)
      }
      st.raf = requestAnimationFrame(tick)
    }

    function handleInputMotionChange(st) {
      if (!st || !st.grow || !st.grow.isConnected) return
      const to = inputMotionTarget(st)
      if (!(to > 0)) return
      if (Math.abs(to - st.target) < 0.5) return
      if (!inputMotionAllowed()) {
        cancelInputAnimation(st)
        st.current = to
        st.target = to
        return
      }
      const from = st.current
      const delta = to - from
      st.target = to
      if (Math.abs(delta) < 0.5) {
        cancelInputAnimation(st)
        st.current = to
        return
      }
      startInputAnimation(st, from, to, delta > 0 ? INPUT_MOTION_GROW_MS : INPUT_MOTION_SHRINK_MS)
    }

    function initInputMotionState(parts) {
      const st = {
        card: parts.card,
        scroll: parts.scroll,
        grow: parts.grow,
        input: parts.input,
        current: 0,
        target: 0,
        raf: 0,
        animating: false,
        from: 0,
        to: 0,
        start: 0,
        duration: 0,
        savedOverflow: null,
        savedGrowOverflow: null,
        heightSet: false,
      }
      const h = st.grow.getBoundingClientRect ? st.grow.getBoundingClientRect().height : 0
      const nat = inputMotionTarget(st)
      if (!(h > 0) || !(nat > 0)) return null
      // 首次见到只记录，不播动画（页面加载 / 新挂载的输入卡）。
      st.current = Math.min(h, nat)
      st.target = nat
      return st
    }

    function disposeInputMotionState(st) {
      if (!st) return
      cancelInputAnimation(st)
      try {
        if (rt.inputMotionByInput && rt.inputMotionByInput.get(st.input) === st) {
          rt.inputMotionByInput.delete(st.input)
          if (rt.inputMotionRO) rt.inputMotionRO.unobserve(st.input)
        }
      } catch {
        /* ignore */
      }
    }

    function syncInputMotion() {
      if (!prefs.inputMotion || typeof document === 'undefined' || !document.querySelectorAll) return
      try {
        const cards = [...document.querySelectorAll('[data-composer-card]')]
        const alive = new Set()
        for (const card of cards) {
          const parts = inputMotionParts(card)
          if (!parts) continue
          let st = rt.inputMotionStates.get(card)
          if (st && (st.grow !== parts.grow || st.input !== parts.input || !st.grow.isConnected)) {
            disposeInputMotionState(st)
            rt.inputMotionStates.delete(card)
            st = null
          }
          if (!st) {
            const fresh = initInputMotionState(parts)
            if (!fresh) continue
            rt.inputMotionStates.set(card, fresh)
            rt.inputMotionByInput.set(parts.input, fresh)
            try {
              if (rt.inputMotionRO) rt.inputMotionRO.observe(parts.input)
            } catch {
              /* ignore */
            }
            alive.add(card)
            continue
          }
          alive.add(card)
          handleInputMotionChange(st)
        }
        for (const [card, st] of [...rt.inputMotionStates]) {
          if (alive.has(card) && st.grow.isConnected) continue
          disposeInputMotionState(st)
          rt.inputMotionStates.delete(card)
        }
      } catch {
        /* ignore */
      }
    }

    function snapAllInputMotion() {
      try {
        for (const st of rt.inputMotionStates.values()) {
          const nat = inputMotionTarget(st)
          cancelInputAnimation(st)
          if (nat > 0) {
            st.current = nat
            st.target = nat
          }
        }
      } catch {
        /* ignore */
      }
    }

    function startInputMotion() {
      if (rt.inputMotionTimer) {
        syncInputMotion()
        return
      }
      if (!rt.inputMotionMedia && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        try {
          rt.inputMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)')
          if (rt.inputMotionMedia && typeof rt.inputMotionMedia.addEventListener === 'function') {
            rt.inputMotionMediaCb = () => {
              if (!inputMotionAllowed()) snapAllInputMotion()
            }
            rt.inputMotionMedia.addEventListener('change', rt.inputMotionMediaCb)
          }
        } catch {
          rt.inputMotionMedia = null
        }
      }
      if (!rt.inputMotionRO && typeof ResizeObserver !== 'undefined') {
        rt.inputMotionRO = new ResizeObserver((entries) => {
          try {
            for (const entry of entries) {
              const st = rt.inputMotionByInput.get(entry.target)
              if (st) handleInputMotionChange(st)
            }
          } catch {
            /* ignore */
          }
        })
      }
      syncInputMotion()
      rt.inputMotionTimer = setInterval(syncInputMotion, 600)
    }

    function stopInputMotion() {
      if (rt.inputMotionTimer) {
        clearInterval(rt.inputMotionTimer)
        rt.inputMotionTimer = 0
      }
      try {
        if (rt.inputMotionMedia && rt.inputMotionMediaCb && typeof rt.inputMotionMedia.removeEventListener === 'function') {
          rt.inputMotionMedia.removeEventListener('change', rt.inputMotionMediaCb)
        }
      } catch {
        /* ignore */
      }
      rt.inputMotionMedia = null
      rt.inputMotionMediaCb = null
      if (rt.inputMotionRO) {
        try {
          rt.inputMotionRO.disconnect()
        } catch {
          /* ignore */
        }
        rt.inputMotionRO = null
      }
      try {
        for (const st of rt.inputMotionStates.values()) cancelInputAnimation(st)
      } catch {
        /* ignore */
      }
      rt.inputMotionStates.clear()
      rt.inputMotionByInput.clear()
      try {
        for (const el of document.querySelectorAll('[data-ahig-input-anim]')) el.removeAttribute('data-ahig-input-anim')
      } catch {
        /* ignore */
      }
    }
    // #endregion

    // #region 思考流逐字动画（v0.10.27）
    // 为什么是「重影」而不是直接包 span：宿主（dsh-client-ui-chat 的 ReasoningRow）
    // 每次追加 token 都让 React 更新它自己的文本节点。把 React 持有的文本节点拆走，
    // React 下次仍会写回那个已脱离文档的旧节点，画面上就会冻住。这里原 Markdown
    // 根和它的子节点一概不动，只把原文字压透明，在上面叠一份 pointer-events:none
    // 的克隆，在克隆里逐字加动画；每次同步都从原件重新读文本重建重影。
    const THINK_ANIM_MS = 280
    const THINK_STAGGER_MS = 12
    // v0.10.28 节拍规划：12ms 只用于慢速流；快速流按「到达间隔 ÷ 本批字数」
    // 收紧每字步距，并给整批设铺开窗口/尾部滞后上限。绝不再把所有超出上限的
    // 新字塞到同一个 delay（旧版 max-delay 截断就是「很多字一起蹦出来」）。
    const THINK_MIN_STEP_MS = 0.1
    const THINK_BURST_WINDOW_MS = 180
    const THINK_MAX_TAIL_MS = 220
    const THINK_IDLE_MS = 360
    const FLOW_BLOCK_MS = 420
    const THINK_GHOST_ATTR = 'data-ahig-think-ghost'

    function thinkReduced() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
      } catch {
        return false
      }
    }
    function thinkingAllowed() {
      return !!prefs.thinkingMotion && !thinkReduced()
    }
    function thinkNow() {
      try {
        return typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now()
      } catch {
        return Date.now()
      }
    }
    function thinkTextNodes(root) {
      const out = []
      if (!root || typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') return out
      const NF = typeof NodeFilter !== 'undefined' ? NodeFilter : { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
      const walker = document.createTreeWalker(root, NF.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement
          if (!p) return NF.FILTER_REJECT
          if (p.closest('[' + THINK_GHOST_ATTR + ']')) return NF.FILTER_REJECT
          if (p.closest('pre,script,style,noscript,textarea,table,svg')) return NF.FILTER_REJECT
          return NF.FILTER_ACCEPT
        },
      })
      let node
      while ((node = walker.nextNode())) out.push(node)
      return out
    }
    function thinkIsLatinWord(cp) {
      return (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122) ||
        cp === 39 || cp === 8217 || cp === 45 || cp === 95 ||
        (cp >= 0xc0 && cp <= 0x24f && cp !== 0xd7 && cp !== 0xf7)
    }
    function thinkGhostOf(root) {
      try {
        for (const ch of root.children) if (ch.hasAttribute(THINK_GHOST_ATTR)) return ch
      } catch {
        /* ignore */
      }
      return null
    }
    function restoreThinkRoot(root) {
      try {
        for (const ch of [...root.children]) if (ch.hasAttribute(THINK_GHOST_ATTR)) ch.remove()
        root.removeAttribute('data-ahig-think-orig')
      } catch {
        /* ignore */
      }
    }
    function makeThinkChar(ch, when, now) {
      const span = document.createElement('span')
      span.className = 'ahig-think-ch'
      span.textContent = ch
      span.style.setProperty('--ahig-think-delay', Math.round((when - now) * 100) / 100 + 'ms')
      return span
    }
    function wrapThinkText(node, base, starts, now) {
      const text = node.nodeValue || ''
      if (!text) return
      const frag = document.createDocumentFragment()
      let plain = ''
      const flush = () => {
        if (plain) {
          frag.appendChild(document.createTextNode(plain))
          plain = ''
        }
      }
      let i = 0
      while (i < text.length) {
        const cp = text.codePointAt(i)
        const ch = String.fromCodePoint(cp)
        const len = ch.length
        if (thinkIsLatinWord(cp)) {
          // 拉丁单词整词不折行（否则 inline-block 的每个字母都能成为断点）；只把其中的新字做成动画 span
          let j = i
          while (j < text.length) {
            const c2 = text.codePointAt(j)
            if (!thinkIsLatinWord(c2)) break
            j += c2 > 0xffff ? 2 : 1
          }
          while (j < text.length && ',.;:!?%)]}'.includes(text[j])) j++
          let any = false
          for (let k = i; k < j; k++) {
            if (starts.has(base + k)) {
              any = true
              break
            }
          }
          if (any) {
            flush()
            const word = document.createElement('span')
            word.className = 'ahig-think-word'
            let wp = ''
            const wflush = () => {
              if (wp) {
                word.appendChild(document.createTextNode(wp))
                wp = ''
              }
            }
            for (let k = i; k < j;) {
              const c2 = text.codePointAt(k)
              const cc = String.fromCodePoint(c2)
              const l2 = cc.length
              if (starts.has(base + k)) {
                wflush()
                word.appendChild(makeThinkChar(cc, starts.get(base + k), now))
              } else {
                wp += cc
              }
              k += l2
            }
            wflush()
            frag.appendChild(word)
          } else {
            plain += text.slice(i, j)
          }
          i = j
          continue
        }
        if (/\s/.test(ch)) {
          plain += ch
          i += len
          continue
        }
        if (starts.has(base + i)) {
          flush()
          frag.appendChild(makeThinkChar(ch, starts.get(base + i), now))
        } else {
          plain += ch
        }
        i += len
      }
      flush()
      try {
        node.parentNode.replaceChild(frag, node)
      } catch {
        /* ignore */
      }
    }
    // 从原件克隆一份重影并插入原件；期间只改写克隆，原件一个节点都不动
    function paintThinkGhost(root, starts, now, newFrom) {
      try {
        const sourceNodes = thinkTextNodes(root)
        const ghost = root.cloneNode(true)
        for (const old of [...ghost.querySelectorAll('[' + THINK_GHOST_ATTR + ']')]) old.remove()
        ghost.removeAttribute('data-ahig-think-orig')
        const ghostNodes = thinkTextNodes(ghost)
        if (ghostNodes.length !== sourceNodes.length) return false
        let base = 0
        for (let i = 0; i < ghostNodes.length; i++) {
          const len = (ghostNodes[i].nodeValue || '').length
          wrapThinkText(ghostNodes[i], base, starts, now)
          base += len
        }
        // v0.10.28：整块都是新字的直接子块（新段落、列表项的新行、新代码块）给一段
        // 块级上浮淡入。只按「起始偏移 >= 本批新增起点」判，旧段落里追加的新字不带动旧块。
        if (Number.isFinite(newFrom)) {
          let off = 0
          for (const child of ghost.children) {
            const len = thinkTextNodes(child).reduce((n, node) => n + (node.nodeValue || '').length, 0)
            const rawLen = (child.textContent || '').length
            if ((len > 0 || rawLen > 0) && off >= newFrom) child.classList.add('ahig-flow-enter')
            off += len
          }
        }
        ghost.setAttribute(THINK_GHOST_ATTR, '1')
        ghost.setAttribute('aria-hidden', 'true')
        ghost.style.setProperty('position', 'absolute', 'important')
        ghost.style.setProperty('left', '0', 'important')
        ghost.style.setProperty('top', '0', 'important')
        ghost.style.setProperty('width', '100%', 'important')
        ghost.style.setProperty('margin', '0', 'important')
        ghost.style.setProperty('pointer-events', 'none', 'important')
        const old = thinkGhostOf(root)
        root.setAttribute('data-ahig-think-orig', '1')
        root.insertBefore(ghost, root.firstChild)
        if (old && old !== ghost) old.remove()
        return true
      } catch (error) {
        warn('思考流动画重影失败', error)
        return false
      }
    }
    function scheduleThinkPrune() {
      try {
        if (rt.thinkPruneTimer) {
          clearTimeout(rt.thinkPruneTimer)
          rt.thinkPruneTimer = 0
        }
        let next = Infinity
        for (const st of rt.thinkStates.values()) for (const t of st.starts.values()) next = Math.min(next, t + THINK_ANIM_MS)
        if (!Number.isFinite(next)) return
        const wait = Math.max(16, next - thinkNow() + 24)
        rt.thinkPruneTimer = setTimeout(() => {
          rt.thinkPruneTimer = 0
          scheduleThinkingSync()
        }, wait)
      } catch {
        /* ignore */
      }
    }
    // v0.10.28：流式输出里的文字根。实机正文根是 CSS Modules 的 *_markdown
    // （没有 data-markdown-variant），思考正文保留旧选择器兼容夹具/旧宿主。
    function streamMarkdownRoots() {
      const roots = new Set()
      if (typeof document === 'undefined' || !document.querySelectorAll) return roots
      const add = (scope) => {
        if (!scope || !scope.querySelectorAll) return
        for (const el of scope.querySelectorAll('[data-markdown-variant],[class*="_markdown"]')) {
          if (el.hasAttribute(THINK_GHOST_ATTR) || el.closest('[' + THINK_GHOST_ATTR + ']')) continue
          roots.add(el)
        }
      }
      for (const row of document.querySelectorAll('[data-variant="think"][data-state="running"]')) add(row)
      for (const host of document.querySelectorAll('[data-streaming]')) {
        if (host.hasAttribute(THINK_GHOST_ATTR) || host.closest('[' + THINK_GHOST_ATTR + ']')) continue
        if (host.matches('[class*="_markdown"]')) roots.add(host)
        add(host)
      }
      return roots
    }
    function flowAnimate(el, px, ms, easing) {
      if (!el || typeof el.animate !== 'function') return null
      try {
        const anim = el.animate(
          [
            { opacity: 0, transform: 'translate3d(0,' + px + 'px,0)' },
            { opacity: 1, transform: 'translate3d(0,0,0)' },
          ],
          { duration: ms, easing: easing || 'cubic-bezier(.2,0,0,1)' },
        )
        if (!rt.flowAnims) rt.flowAnims = new Set()
        rt.flowAnims.add(anim)
        const done = () => { try { rt.flowAnims && rt.flowAnims.delete(anim) } catch { /* ignore */ } }
        if (anim.finished && anim.finished.then) anim.finished.then(done, done)
        else setTimeout(done, ms + 60)
        return anim
      } catch {
        return null
      }
    }
    function flowToolState(row) {
      const el = row.querySelector('[data-slot="tool.call.toolview"] [data-state]')
      return el ? { el, state: el.getAttribute('data-state') || '' } : null
    }
    function flowRecordTool(row) {
      const info = flowToolState(row)
      if (info) rt.flowTool.set(row, info.state)
    }
    // 原节点上的入场：新工具调用行 / 新思考行 / 正在流出的正文里首次出现的
    // 直接子块（新段落、标题、列表、代码块等）。不接管交互，不改内容，只动
    // opacity/transform；宿主自己的折叠展开有 data-chat-motion，直接跳过。
    // 首次运行、切换会话或一次出现超过 4 个流节点视为基线/整页加载，不补播。
    function syncFlowEntrance(now, roots) {
      if (typeof document === 'undefined' || !document.querySelectorAll) return
      if (!rt.flowRows) { rt.flowRows = new WeakSet(); rt.flowBlocks = new WeakMap(); rt.flowTool = new WeakMap(); rt.flowAnims = new Set(); rt.flowInit = false }
      const rows = [...document.querySelectorAll('[data-chat-flow-key]')]
      const unseen = []
      for (const r of rows) {
        if (rt.flowRows.has(r)) continue
        const kind = r.getAttribute('data-chat-flow-kind') || ''
        if ((kind === 'tool-call' || kind === 'assistant-step') && !(r.innerText || '').trim()) continue
        unseen.push(r)
      }
      const bulk = !rt.flowInit || unseen.length > 4
      for (const r of unseen) {
        rt.flowRows.add(r)
        flowRecordTool(r)
        if (bulk) continue
        const kind = r.getAttribute('data-chat-flow-kind') || ''
        if ((kind === 'tool-call' || kind === 'assistant-step') && !r.hasAttribute('data-chat-motion')) flowAnimate(r, 6, 200)
      }
      if (!bulk) {
        for (const r of rows) {
          if (r.getAttribute('data-chat-flow-kind') !== 'tool-call') continue
          const info = flowToolState(r)
          if (!info) continue
          const prev = rt.flowTool.get(r)
          rt.flowTool.set(r, info.state)
          if (prev === 'running' && (info.state === 'ok' || info.state === 'error')) flowAnimate(info.el, 2, 180)
        }
      }
      rt.flowInit = true
      for (const root of roots) {
        const kids = [...root.children].filter((el) => !el.hasAttribute(THINK_GHOST_ATTR))
        let seen = rt.flowBlocks.get(root)
        if (!seen) { rt.flowBlocks.set(root, new Set(kids)); continue }
        // 正在走文字重影的根：新块的入场由重影里的 .ahig-flow-enter 负责，
        // 原件此刻被压透明，不给它再起一份隐藏动画（否则重影撤走时会跳相位）。
        const ghosted = root.hasAttribute('data-ahig-think-orig') || !!thinkGhostOf(root)
        for (const child of kids) {
          if (seen.has(child)) continue
          seen.add(child)
          if (!ghosted) flowAnimate(child, 6, FLOW_BLOCK_MS, 'cubic-bezier(.22,1,.36,1)')
        }
      }
    }
    function syncThinkingMotion() {
      if (typeof document === 'undefined' || !document.querySelectorAll) return
      if (!thinkingAllowed()) {
        for (const root of [...rt.thinkStates.keys()]) restoreThinkRoot(root)
        rt.thinkStates.clear()
        return
      }
      const now = thinkNow()
      const roots = streamMarkdownRoots()
      for (const [root, st] of [...rt.thinkStates]) {
        if (!roots.has(root) || !root.isConnected) {
          restoreThinkRoot(root)
          rt.thinkStates.delete(root)
        }
      }
      for (const root of roots) {
        let nodes
        try {
          nodes = thinkTextNodes(root)
        } catch {
          continue
        }
        let cur = ''
        for (const n of nodes) cur += n.nodeValue || ''
        if (!cur) {
          restoreThinkRoot(root)
          rt.thinkStates.delete(root)
          continue
        }
        let st = rt.thinkStates.get(root)
        if (!st) {
          // 第一次看到：已有文字按静态显示，从下一批新字开始逐个流出
          rt.thinkStates.set(root, { text: cur, starts: new Map(), nextAt: 0, lastAt: 0, lastStep: 0, lastCount: 0 })
          restoreThinkRoot(root)
          continue
        }
        let pruned = false
        let newFrom = Infinity
        for (const [idx, when] of [...st.starts]) {
          if (now >= when + THINK_ANIM_MS) {
            st.starts.delete(idx)
            pruned = true
          }
        }
        let changed = false
        if (cur === st.text) {
          if (st.starts.size && thinkGhostOf(root) && !pruned) {
            scheduleThinkPrune()
            continue
          }
          if (!st.starts.size) {
            restoreThinkRoot(root)
            continue
          }
        } else if (cur.length > st.text.length && cur.startsWith(st.text)) {
          // 流式追加：只给后缀的新字排时间表，已有文字与正在途中的字保持原相位
          const base = st.text.length
          newFrom = base
          let count = 0
          for (let i = base; i < cur.length;) {
            const ch = String.fromCodePoint(cur.codePointAt(i))
            if (!/\s/.test(ch)) count++
            i += ch.length
          }
          // v0.10.28：全局节拍器。每字都有不同的起始时刻，且是「接着上一批排」，
          // 不是每批都从 now 重新点火（并发批叠在一起就会成团跳出）。
          let step = THINK_STAGGER_MS
          const dt = st.lastAt ? now - st.lastAt : 0
          if (count > 0 && dt > 0 && dt < THINK_IDLE_MS) {
            // 快速流：按到达速度收紧（留 10% 余量把积压慢慢排空）
            step = Math.min(step, Math.max(THINK_MIN_STEP_MS, (dt / count) * 0.9))
          }
          if (count > 1) {
            // 大块一次到达：这一批铺在窗口内，不能都挤在同一个时刻
            step = Math.min(step, Math.max(THINK_MIN_STEP_MS, THINK_BURST_WINDOW_MS / (count - 1)))
          }
          const t0 = Math.max(now, Number.isFinite(st.nextAt) ? st.nextAt : 0)
          if (count > 1) {
            // 尾部滞后上限：最早可用的铺开时长只剩这么多时进一步收紧
            const remain = Math.max(0, THINK_MAX_TAIL_MS - (t0 - now))
            step = Math.min(step, Math.max(THINK_MIN_STEP_MS, remain / (count - 1)))
          }
          let seq = 0
          for (let i = base; i < cur.length;) {
            const cp = cur.codePointAt(i)
            const ch = String.fromCodePoint(cp)
            if (!/\s/.test(ch)) {
              st.starts.set(i, Math.round((t0 + seq * step) * 100) / 100)
              seq++
            }
            i += ch.length
          }
          if (count > 0) {
            st.nextAt = Math.round((t0 + count * step) * 100) / 100
            st.lastAt = now
            st.lastStep = step
            st.lastCount = count
          }
          st.text = cur
          changed = true
        } else {
          // 非追加替换（翻译切换、整段重排、编辑等）：不给整屏补动画，只在有字正在途时重画静态底
          st.text = cur
          st.starts.clear()
          st.nextAt = 0
          st.lastAt = 0
          pruned = true
        }
        if (st.starts.size) {
          // v0.10.28：只在内容追加或还没有重影时重建；旧的「每播完一个字就整层
          // 重建」会让 DOM 与合成层反复重置，看起来像闪一下。播完的字留在重影里
          // 就是静态终态，不再重画。
          if (changed || !thinkGhostOf(root)) paintThinkGhost(root, st.starts, now, newFrom)
          scheduleThinkPrune()
        } else {
          restoreThinkRoot(root)
        }
      }
      // 放在逐字重影更新之后：此时能知道该根是否由重影接管，避免同一新块双动画
      syncFlowEntrance(now, roots)
    }
    function scheduleThinkingSync() {
      if (rt.thinkSyncTimer || !prefs.thinkingMotion) return
      rt.thinkSyncTimer = setTimeout(() => {
        rt.thinkSyncTimer = 0
        try {
          syncThinkingMotion()
        } catch (error) {
          warn('思考流同步失败', error)
        }
      }, 16)
    }
    function startThinkingMotion() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return
      try {
        if (!rt.thinkObserver && typeof MutationObserver === 'function' && document.body) {
          rt.thinkObserver = new MutationObserver(() => {
            if (prefs.thinkingMotion) scheduleThinkingSync()
          })
          rt.thinkObserver.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['data-state', 'data-expanded', 'data-variant', 'data-translation-state', 'data-translation-view'],
          })
        }
      } catch {
        /* ignore */
      }
      scheduleThinkingSync()
    }
    function stopThinkingMotion() {
      try {
        if (rt.thinkObserver) rt.thinkObserver.disconnect()
      } catch {
        /* ignore */
      }
      rt.thinkObserver = null
      if (rt.thinkSyncTimer) {
        clearTimeout(rt.thinkSyncTimer)
        rt.thinkSyncTimer = 0
      }
      if (rt.thinkPruneTimer) {
        clearTimeout(rt.thinkPruneTimer)
        rt.thinkPruneTimer = 0
      }
      try {
        for (const root of [...rt.thinkStates.keys()]) restoreThinkRoot(root)
        for (const el of document.querySelectorAll('[data-ahig-think-orig]')) restoreThinkRoot(el)
        for (const el of document.querySelectorAll('.ahig-flow-enter')) el.classList.remove('ahig-flow-enter')
        if (rt.flowAnims) for (const anim of rt.flowAnims) anim.cancel()
      } catch {
        /* ignore */
      }
      rt.flowAnims = new Set()
      rt.flowRows = new WeakSet()
      rt.flowBlocks = new WeakMap()
      rt.flowTool = new WeakMap()
      rt.flowInit = false
      rt.thinkStates.clear()
    }
    // #endregion

    // #region 生命周期
    const rt = {
      ctx: null,
      theme: null,
      slots: null,
      styleEl: null,
      tokenDisposers: [],
      appliedLayers: [],
      enterObserver: null,
      tabsTimer: 0,
      tabsBound: false,
      twolineTimer: 0,
      twolineResize: null,
      twolineRaf: 0,
      twolineRO: null,
      twolineObserved: null,
      inputMotionTimer: 0,
      inputMotionRO: null,
      inputMotionStates: new Map(),
      inputMotionByInput: new Map(),
      inputMotionMedia: null,
      inputMotionMediaCb: null,
      thinkObserver: null,
      thinkSyncTimer: 0,
      thinkPruneTimer: 0,
      thinkStates: new Map(),
      dragBound: false,
      dragSrc: null,
      dragCard: null,
      dragCardOffset: null,
      dragGhost: null,
      dragMode: '',
      dragSlotLayer: null,
      dragSlot: null,
      dragLine: null,
      dragLanding: '',
    }

    function teardown() {
      stopTransitionObserver()
      stopTabs()
      stopDesignChip()
      stopTwoline()
      stopThinkingMotion()
      stopInputMotion()
      stopDragDecor()
      for (const dispose of rt.tokenDisposers.splice(0)) {
        try {
          dispose()
        } catch {
          /* ignore */
        }
      }
      try {
        if (rt.styleEl) rt.styleEl.remove()
      } catch {
        /* ignore */
      }
      rt.styleEl = null
      rt.appliedLayers = []
      try {
        const el = document.documentElement
        for (const attr of [
          'data-ahig',
          'data-ahig-statusbar',
          'data-ahig-motion',
          'data-ahig-squircle',
          'data-ahig-material',
          'data-ahig-radius',
          'data-ahig-rhythm',
          'data-ahig-chrome',
          'data-ahig-measure',
          'data-ahig-chips',
          'data-ahig-sidebar',
          'data-ahig-transition',
          'data-ahig-drag',
          'data-ahig-dwmc',
          'data-ahig-inputmotion',
          'data-ahig-thinking',
        ]) {
          el.removeAttribute(attr)
        }
      } catch {
        /* ignore */
      }
    }


    function apply(ctx) {
      rt.ctx = ctx
      rt.slots = ctx && ctx.slots
      rt.theme = (ctx && ctx.theme) || null

      if (!rt.slots || typeof rt.slots.register !== 'function') {
        warn('slots 服务不可用，插件不启动')
        return
      }

      prefs = load()
      installStyle()
      // 单源：启动期与设置变更走同一条路（applyPrefs 里带 syncAttrs / 令牌层 /
      // 切换动画 / 拖拽 / 标签条 startTabs）。以前这里手抄了一份子集，
      // 漏掉 startTabs ⇒ 只有动过设置才画分段控件，重排（换会话/发消息）后
      // 新 DOM 节点再也没人画，真机上就退回宿主下划线样式。
      applyPrefs()
      try {
        const registerSettings = function* () {
          yield rt.slots.register(
            { name: SETTINGS_SLOT, id: SETTINGS_ID, order: 72, label: () => SETTINGS_LABEL },
            SettingsBoundary,
          )
        }
        rt.slots.inject(SETTINGS_SLOT, registerSettings)
      } catch (error) {
        warn('注册 ' + SETTINGS_SLOT + ' 失败', error)
      }

      if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => {
          teardown()
          log('已卸载')
        })
      }

      log('client ready', VERSION, prefs)
    }
    // #endregion

    module.exports = {
      name: 'dsh-apple-hig-client',
      inject: ['slots', 'theme'],
      apply,
    }

    // 便于手工排查：控制台里 dshAppleHig.reset() / .get() / .layers()
    if (typeof window !== 'undefined') {
      window.dshAppleHig = {
        version: VERSION,
        get: () => ({ ...prefs }),
        layers: () => rt.appliedLayers.slice(),
        patches: () => tokenGroups(prefs).map(([name]) => name),
        set: (next) => patch(next),
        reset: () => save(defaults()),
        // 手动跑一拍（夹具用来验证 src 消失后再回来能自动复原、且轮询没被清掉）
        designTick: () => {
          syncDesignChip()
          return {
            chip: !!document.querySelector('[data-ahig-design="1"]'),
            timer: !!rt.designTimer,
          }
        },
        // 设计模式搬运的自检：src=原按钮在不在 / host=模型槽在不在 / chip=代理按钮在不在
        design: () => {
          const src = designSource()
          const host = designHost()
          const chip = document.querySelector('[data-ahig-design="1"]')
          return {
            pref: prefs.designChip,
            src: !!src,
            srcHidden: !!(src && src.getAttribute(DESIGN_HIDDEN) === '1'),
            srcOn: src ? designState(src) : null,
            host: !!host,
            chip: !!chip,
            chipOn: chip ? chip.getAttribute('data-on') === '1' : null,
            chipText: chip ? chip.textContent : null,
            target: host ? (host.target.getAttribute('data-slot') || host.target.tagName) : null,
            parent: host ? (host.parent.className || host.parent.tagName) : null,
            mode: host ? host.mode : null,
            timer: !!rt.designTimer,
            diag: (() => {
              try {
                return localStorage.getItem(DESIGN_DIAG_KEY) || ''
              } catch {
                return ''
              }
            })(),
          }
        },
        // 标签条去重：被隐藏的重复标签数量（0 = 没有重复）
        tabs: () => {
          // 调试/演算入口必须强制重算：正常路径有签名短路，尺寸变化由 ResizeObserver 负责
          rt.tabsDirty = true
          syncTabs()
          const l = tabsList()
          const bs = l ? tabsBtns(l) : []
          const seg = bs.length ? Math.round(bs[0].getBoundingClientRect().width) : 0
          return {
            on: !!(l && l.getAttribute(TABS_ON) === '1'),
            buttons: bs.length,
            seg,
            track: l ? Math.round(l.getBoundingClientRect().width) : 0,
            rail: l ? l.style.getPropertyValue('--ahig-seg-w') : '',
            text: bs.map((b) => Math.round(b.textContent.trim().length)),
          }
        },
        // 输入框收展动画自检（只读）：当前每张卡的自然目标 / 正在显示的高度 / 是否在动画
        inputMotion: () => ({
          enabled: !!prefs.inputMotion,
          allowed: inputMotionAllowed(),
          timer: !!rt.inputMotionTimer,
          reduced: motionReduced(),
          items: [...rt.inputMotionStates.values()].map((st) => ({
            current: Math.round(st.current * 100) / 100,
            target: Math.round(st.target * 100) / 100,
            animating: !!st.animating,
            mode: st.grow.getAttribute('data-ahig-input-anim') || '',
          })),
        }),
        // 思考流逐字动画自检（只读）：正在显示的思考行 / 是否在重影 / 本批还在途的字数 / 是否启用了观察器
        thinking: () => {
          const rows = typeof document !== 'undefined'
            ? [...document.querySelectorAll('[data-variant="think"]')].map((row) => {
                const md = row.querySelector('[data-markdown-variant]')
                const st = md ? rt.thinkStates.get(md) : null
                const nnow = thinkNow()
                return {
                  state: row.getAttribute('data-state') || '',
                  expanded: row.getAttribute('data-expanded') || '',
                  chars: md ? thinkTextNodes(md).reduce((n, node) => n + (node.nodeValue || '').length, 0) : 0,
                  ghost: !!(md && thinkGhostOf(md)),
                  orig: !!(md && md.getAttribute('data-ahig-think-orig') === '1'),
                  pendingMs: st && st.starts.size ? Math.max(0, Math.round((st.nextAt - nnow) * 10) / 10) : 0,
                  stepMs: st ? Math.round((st.lastStep || 0) * 100) / 100 : 0,
                  batch: st ? st.lastCount || 0 : 0,
                }
              })
            : []
          const now = thinkNow()
          let active = 0
          for (const st of rt.thinkStates.values()) {
            for (const t of st.starts.values()) if (now < t + THINK_ANIM_MS) active++
          }
          return {
            enabled: !!prefs.thinkingMotion,
            allowed: thinkingAllowed(),
            observer: !!rt.thinkObserver,
            rows,
            active,
            tracked: rt.thinkStates.size,
          }
        },
        // 拖拽读数（只读）：宿主自己算的落点 + 本层装饰是否生效
        drag: () => dragSnapshot(),
      }
    }

    return module.exports
  },
})
