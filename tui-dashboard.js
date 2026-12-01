#!/usr/bin/env node
/**
 * TUI Dashboard for opencode-statboard
 * Terminal-based dashboard using blessed
 */

const blessed = require('blessed');
const http = require('http');
const zlib = require('zlib');
const { spawn } = require('child_process');
const path = require('path');
const pkg = require('./package.json');

const I18N = {
  en: {
    title: 'opencode-statboard v{version}  TUI',
    keys: '[1]Overview [2]Projects [3]Models [4]Trend [5]Heatmap [W]Web [R]Refresh [Q]Quit [L]Lang',
    footer: 'Last update: {time}  |  View: {view}  |  W:Web R:Refresh Q:Quit',
    loading: 'Loading data...',
    error: 'Error: {error}',
    overview: 'OVERVIEW',
    projects: 'PROJECTS',
    models: 'MODELS',
    trend: 'TREND (90 days)',
    heatmap: 'HEATMAP',
    noData: 'No data',
    sessions: 'Sessions',
    main: 'main',
    total: 'total',
    projectsLabel: 'Projects',
    days: 'Days',
    messages: 'Messages',
    tokens: 'Tokens',
    input: 'Input',
    output: 'Output',
    reasoning: 'Reasoning',
    cacheRead: 'Cache Read',
    cacheWrite: 'Cache Write',
    total: 'Total',
    cost: 'Cost',
    marketValue: 'Market Value',
    saved: 'Saved',
    openrouterQuota: 'OpenRouter Quota',
    avgCostDay: 'Avg Cost/Day',
    avgTokensDay: 'Avg Tokens/Day',
    projectHeader: '{Project:<45} {Sessions:>10} {Tokens:>18} {Cost:>14}',
    modelHeader: '{Model:<40} {Provider:<14} {Tokens:>18} {Cost:>12} {Speed:>10}',
    unknown: 'unknown',
    today: 'Today',
    version: 'Version',
    day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', all: 'All',
    range: 'Range'
  },
  zh: {
    title: 'opencode-statboard v{version}  TUI',
    keys: '[1]總覽 [2]專案 [3]模型 [4]趨勢 [5]熱力 [W]網頁 [R]重整 [Q]離開 [L]語言',
    footer: '上次更新: {time}  |  視圖: {view}  |  W:網頁 R:重整 Q:離開',
    loading: '載入資料中...',
    error: '錯誤: {error}',
    overview: '總覽',
    projects: '專案',
    models: '模型',
    trend: '趨勢 (90 天)',
    heatmap: '熱力圖',
    noData: '無資料',
    sessions: '會話',
    main: '主',
    total: '總計',
    projectsLabel: '專案數',
    days: '天數',
    messages: '訊息',
    tokens: 'Token',
    input: '輸入',
    output: '輸出',
    reasoning: '推理',
    cacheRead: '快取讀取',
    cacheWrite: '快取寫入',
    total: '總計',
    cost: '成本',
    marketValue: '市場價值',
    saved: 'Saved',
    openrouterQuota: 'OpenRouter 額度',
    avgCostDay: '日均成本',
    avgTokensDay: '日均Token',
    projectHeader: '{專案:<45} {會話:>10} {Token:>18} {成本:>14}',
    modelHeader: '{模型:<40} {供應商:<14} {Token:>18} {成本:>12} {速度:>10}',
    unknown: '未知',
    today: '今天',
    version: '版本',
    sun: '日', mon: '一', tue: '二', wed: '三', thu: '四', fri: '五', sat: '六',
    day: '日', week: '周', month: '月', quarter: '季', all: '全',
    range: '範圍'
  },
  en: {
    title: 'opencode-statboard v{version}  TUI',
    keys: '[1]Overview [2]Projects [3]Models [4]Trend [5]Heatmap [W]Web [R]Refresh [Q]Quit [L]Lang',
    footer: 'Last update: {time}  |  View: {view}  |  W:Web R:Refresh Q:Quit',
    loading: 'Loading data...',
    error: 'Error: {error}',
    overview: 'OVERVIEW',
    projects: 'PROJECTS',
    models: 'MODELS',
    trend: 'TREND (90 days)',
    heatmap: 'HEATMAP',
    noData: 'No data',
    sessions: 'Sessions',
    main: 'main',
    total: 'total',
    projectsLabel: 'Projects',
    days: 'Days',
    messages: 'Messages',
    tokens: 'Tokens',
    input: 'Input',
    output: 'Output',
    reasoning: 'Reasoning',
    cacheRead: 'Cache Read',
    cacheWrite: 'Cache Write',
    total: 'Total',
    cost: 'Cost',
    marketValue: 'Market Value',
    saved: 'Saved',
    openrouterQuota: 'OpenRouter Quota',
    avgCostDay: 'Avg Cost/Day',
    avgTokensDay: 'Avg Tokens/Day',
    projectHeader: '{Project:<45} {Sessions:>10} {Tokens:>18} {Cost:>14}',
    modelHeader: '{Model:<40} {Provider:<14} {Tokens:>18} {Cost:>12} {Speed:>10}',
    unknown: 'unknown',
    today: 'Today',
    version: 'Version',
    sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat'
  }
};

class TUIServer {
  constructor(options = {}) {
    this.port = options.port || 4868;
    this.host = options.host || '127.0.0.1';
    this.serverProcess = null;
    this.screen = null;
    this.layout = {};
    this.data = {
      overview: null,
      projects: [],
      models: [],
      trend: null,
      loading: true,
      error: null
    };
    this.currentView = 'overview';
    this.views = ['overview', 'projects', 'models', 'trend', 'heatmap'];
    this.pollInterval = null;
    this.lastUpdate = null;
    this._earlyLogs = [];
    this.lang = 'zh'; // Default to Chinese
    this.timeRange = 7; // Default to 7 days (week)
    this.timeRanges = [
      { key: 'd', days: 1, label: { en: 'Day', zh: '日' } },
      { key: 'w', days: 7, label: { en: 'Week', zh: '周' } },
      { key: 'm', days: 30, label: { en: 'Month', zh: '月' } },
      { key: 'q', days: 90, label: { en: 'Quarter', zh: '季' } },
      { key: 'a', days: -1, label: { en: 'All', zh: '全' } }
    ];
  }

  async start() {
    this.startServer();
    await this.sleep(3000);
    // Health check: wait for server to be ready
    for (let i = 0; i < 10; i++) {
      try {
        await this.fetchData('/api/stats?days=7');
        break;
      } catch {
        await this.sleep(500);
      }
    }
    this.initTUI();
    this.startPolling();
    process.on('SIGINT', () => this.shutdown());
    process.on('SIGTERM', () => this.shutdown());
  }

  startServer() {
    const serverPath = path.join(__dirname, 'server.js');
    this.serverProcess = spawn('node', [serverPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OC_PORT: String(this.port) }
    });

    this.serverProcess.stdout.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg) this.log('[SERVER] ' + msg);
    });

    this.serverProcess.stderr.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg) this.log('[SERVER ERR] ' + msg);
    });

    this.serverProcess.on('close', (code) => {
      this.log('Server exited with code ' + code);
    });
  }

  async fetchData(endpoint) {
    return new Promise((resolve, reject) => {
      const req = http.get('http://' + this.host + ':' + this.port + endpoint, (res) => {
        const encoding = res.headers['content-encoding'];
        let stream = res;
        if (encoding && encoding.includes('gzip')) {
          stream = res.pipe(zlib.createGunzip());
        }
        let data = '';
        stream.on('data', chunk => data += chunk);
        stream.on('end', () => {
          try {
            const raw = res.headers['content-type']?.includes('utf-16') 
              ? Buffer.from(data, 'utf16le').toString('utf8')
              : data;
            resolve(JSON.parse(raw));
          } catch (e) {
            reject(e);
          }
        });
        stream.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(10000, () => req.destroy(new Error('Request timeout')));
    });
  }

  async pollData() {
    try {
      const days = this.timeRange;
      const trendDays = days === -1 ? 90 : days; // trend uses 90 for "all"
      const [stats, report, models, trend] = await Promise.all([
        this.fetchData('/api/stats?days=' + days),
        this.fetchData('/api/report?days=' + days),
        this.fetchData('/api/stats?days=' + days).then(r => r.models || []),
        this.fetchData('/api/stats?days=' + trendDays)
      ]);

      // Parse stats response
      const statsData = stats.data || stats;
      const overview = statsData.overview || {};
      const cost = statsData.cost || {};
      const tools = statsData.tools || [];

      // Parse report for projects (from agents)
      const reportData = report.report || report;
      const agents = reportData.agents || [];
      const projects = (agents || [])
        .filter(a => a.sessions > 0)
        .map(a => ({
          name: a.agent,
          mainSessionCount: a.sessions,
          sessionCount: a.sessions,
          tokens: { total: (a.tok_in || 0) + (a.tok_out || 0) + (a.tok_reasoning || 0) + (a.cache_read || 0) },
          cost: a.cost || 0
        }));

      // Parse trend
      const trendData = trend.trend || trend;

      // Quota (fire and forget, cached server-side 5 min)
      this.fetchData('/api/openrouter-quota').then(q => { this.quota = q; }).catch(() => {});

      // Handle overview.sessions being a number or object
      const sessionsValue = overview.sessions;
      const sessionsObj = typeof sessionsValue === 'number' 
        ? { main: sessionsValue, total: sessionsValue } 
        : (sessionsValue || { main: 0, total: 0 });
      // Projects count from agents in report
      const projectsCount = projects.length;

      this.data = {
        overview: {
          sessions: sessionsObj,
          projects: projectsCount,
          days: overview.days || 0,
          messages: overview.messages || 0
        },
        projects: Array.isArray(projects) ? projects : [],
        models: Array.isArray(models) ? models : [],
        trend: trendData,
        tokens: {
          input: cost.input || 0,
          output: cost.output || 0,
          reasoning: cost.reasoning || 0,
          cacheRead: cost.cacheRead || 0,
          cacheWrite: cost.cacheWrite || 0,
          total: (cost.input || 0) + (cost.output || 0) + (cost.reasoning || 0) + (cost.cacheRead || 0) + (cost.cacheWrite || 0)
        },
        cost: {
          total: cost.total || 0,
          marketValue: cost.marketTotal || 0,
          saved: cost.savedTotal || 0,
          savedPct: cost.proxyShare || 0,
          avgCostPerDay: cost.avgDay || 0,
          avgTokensPerDay: cost.avgTokensDay || 0
        },
        loading: false,
        error: null,
        lastUpdate: new Date()
      };
      this.lastUpdate = new Date();
      this.render();
    } catch (e) {
      this.data.error = e.message;
      this.data.loading = false;
      this.render();
    }
  }

  startPolling() {
    this.pollData();
    this.pollInterval = setInterval(() => this.pollData(), 15000);
  }

  initTUI() {
    this.screen = blessed.screen({
      smartCSR: true,
      title: 'opencode-statboard TUI v' + pkg.version,
      fullUnicode: true,
      autoPadding: false
    });

    this.screen.key(['q', 'C-c', 'escape'], () => this.shutdown());
    this.screen.key(['1'], () => this.switchView('overview'));
    this.screen.key(['2'], () => this.switchView('projects'));
    this.screen.key(['3'], () => this.switchView('models'));
    this.screen.key(['4'], () => this.switchView('trend'));
    this.screen.key(['5'], () => this.switchView('heatmap'));
    this.screen.key(['tab'], () => this.nextView());
    this.screen.key(['S-tab'], () => this.prevView());
    this.screen.key(['r'], () => this.pollData());
    this.screen.key(['w'], () => this.openWeb());
    this.screen.key(['l'], () => this.toggleLang());

    // Time range keys
    this.timeRanges.forEach(tr => {
      this.screen.key([tr.key], () => this.setTimeRange(tr.days));
    });

    this.createLayout();
    this.render();
  }

  toggleLang() {
    this.lang = this.lang === 'zh' ? 'en' : 'zh';
    this.createLayout();
    this.render();
  }

  setTimeRange(days) {
    this.timeRange = days;
    this.pollData();
    this.createLayout();
    this.render();
  }

  getTimeRangeLabel() {
    const tr = this.timeRanges.find(r => r.days === this.timeRange);
    return tr ? tr.label[this.lang] : String(this.timeRange);
  }

  t(key) {
    return I18N[this.lang][key] || key;
  }

  createLayout() {
    // Remove old layout if exists
    if (this.layout.header) this.screen.remove(this.layout.header);
    if (this.layout.main) this.screen.remove(this.layout.main);
    if (this.layout.footer) this.screen.remove(this.layout.footer);

    const t = this.t.bind(this);

    this.layout.header = blessed.box({
      top: 0,
      left: 0,
      width: '100%',
      height: 3,
      tags: true,
      border: { type: 'line' },
      style: { border: { fg: 'cyan' } },
      content: '{center}{bold}' + t('title').replace('{version}', pkg.version) + '{/bold}  |  ' + t('keys') + '  [L]Lang  |  ' + t('range') + ': ' + this.getTimeRangeLabel() + '{/center}'
    });

    this.layout.main = blessed.box({
      top: 3,
      bottom: 3,
      left: 0,
      width: '100%',
      tags: true,
      border: { type: 'line' },
      style: { border: { fg: 'blue' } },
      scrollable: true,
      alwaysScroll: true,
      keys: true,
      vi: true,
      mouse: true
    });

    this.layout.footer = blessed.box({
      bottom: 0,
      left: 0,
      width: '100%',
      height: 3,
      tags: true,
      border: { type: 'line' },
      style: { border: { fg: 'green' } },
      content: '{center}' + t('footer').replace('{time}', this.lastUpdate ? this.lastUpdate.toLocaleTimeString() : 'never').replace('{view}', t(this.currentView)) + '{/center}'
    });

    this.screen.append(this.layout.header);
    this.screen.append(this.layout.main);
    this.screen.append(this.layout.footer);
  }

  switchView(view) {
    if (this.views.includes(view)) {
      this.currentView = view;
      this.selectedIndex = 0;
      this.updateFooter();
      this.render();
    }
  }

  nextView() {
    const idx = this.views.indexOf(this.currentView);
    this.currentView = this.views[(idx + 1) % this.views.length];
    this.selectedIndex = 0;
    this.updateFooter();
    this.render();
  }

  prevView() {
    const idx = this.views.indexOf(this.currentView);
    this.currentView = this.views[(idx - 1 + this.views.length) % this.views.length];
    this.selectedIndex = 0;
    this.updateFooter();
    this.render();
  }

  updateFooter() {
    const t = this.t.bind(this);
    const time = this.lastUpdate ? this.lastUpdate.toLocaleTimeString() : 'never';
    this.layout.footer.setContent(
      '{center}' + t('footer').replace('{time}', time).replace('{view}', t(this.currentView)) + '{/center}'
    );
  }

  openWeb() {
    const url = 'http://' + this.host + ':' + this.port;
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  }

  getContentWidth() {
    const mainWidth = this.layout.main.width;
    return typeof mainWidth === 'number' ? mainWidth - 2 : this.screen.width - 4;
  }

  getContentHeight() {
    const mainHeight = this.layout.main.height;
    if (typeof mainHeight === 'number') return mainHeight - 2;
    return this.screen.height - 8; // header(3) + footer(3) + borders(2)
  }

  render() {
    if (this.data.loading) {
      this.layout.main.setContent('{center}{bold}Loading data...{/bold}{/center}');
    } else if (this.data.error) {
      this.layout.main.setContent('{center}{red-fg}{bold}Error: ' + this.escape(this.data.error) + '{/bold}{/red-fg}{/center}');
    } else {
      this.layout.main.setContent(this.renderCurrentView());
    }
    this.updateFooter();
    this.screen.render();
  }

  renderCurrentView() {
    switch (this.currentView) {
      case 'overview': return this.renderOverview();
      case 'projects': return this.renderProjects();
      case 'models': return this.renderModels();
      case 'trend': return this.renderTrend();
      case 'heatmap': return this.renderHeatmap();
      default: return '{center}Unknown view{/center}';
    }
  }

  fillScreen(lines) {
    const height = this.getContentHeight();
    const width = this.getContentWidth();
    const contentWidth = width - 2; // account for borders
    const contentHeight = height - 2;
    while (lines.length < contentHeight) lines.push('');
    return lines.map(l => l.padEnd(contentWidth)).join('\n');
  }

  renderOverview() {
    const ov = this.data;
    const t = this.t.bind(this);
    if (!ov || ov.loading) return '{center}{bold}' + t('loading') + '{/bold}{/center}';

    const tokens = ov.tokens || {};
    const cost = ov.cost || {};

    const lines = [
      '{center}{bold}\u2501\u2501\u2501 ' + t('overview') + ' \u2501\u2501\u2501{/bold}{/center}',
      '',
      '{bold}' + t('sessions') + ':{/bold} ' + (ov.overview?.sessions?.main || 0) + ' ' + t('main') + ' / ' + (ov.overview?.sessions?.total || 0) + ' ' + t('total'),
      '{bold}' + t('projectsLabel') + ':{/bold} ' + (ov.overview?.projects || 0),
      '{bold}' + t('days') + ':{/bold} ' + (ov.overview?.days || 0),
      '{bold}' + t('messages') + ':{/bold} ' + (ov.overview?.messages || 0),
      '',
      '{bold}' + t('tokens') + ':{/bold}',
      '  ' + t('input') + ':        ' + this.formatNumber(tokens.input || 0),
      '  ' + t('output') + ':       ' + this.formatNumber(tokens.output || 0),
      '  ' + t('reasoning') + ':    ' + this.formatNumber(tokens.reasoning || 0),
      '  ' + t('cacheRead') + ':   ' + this.formatNumber(tokens.cacheRead || 0),
      '  ' + t('cacheWrite') + ':  ' + this.formatNumber(tokens.cacheWrite || 0),
      '  {bold}' + t('total') + ':        ' + this.formatNumber(tokens.total || 0) + '{/bold}',
      '',
      '{bold}' + t('cost') + ':{/bold} ' + this.formatCost(cost.total || 0),
      '{bold}' + t('marketValue') + ':{/bold} ' + this.formatCost(cost.marketValue || 0),
      '{bold}' + t('saved') + ':{/bold} ' + this.formatCost(cost.saved || 0) + (cost.savedPct ? ' (' + cost.savedPct + '%)' : ''),
      '',
      '{bold}' + t('avgCostDay') + ':{/bold} ' + this.formatCost(cost.avgCostPerDay || 0),
      '{bold}' + t('avgTokensDay') + ':{/bold} ' + this.formatNumber(cost.avgTokensPerDay || 0)
    ];
    if (this.quota && this.quota.ok && this.quota.accounts && this.quota.accounts.length) {
      lines.push('');
      lines.push('{bold}' + t('openrouterQuota') + ':{/bold}');
      for (const a of this.quota.accounts) {
        if (a.error) { lines.push('  ' + a.label + ': ' + a.error); continue; }
        const free = a.freeModelDaily || {};
        const rem = a.remainingUsd != null ? this.formatCost(a.remainingUsd) : '—';
        const lim = a.limitUsd != null ? this.formatCost(a.limitUsd) : 'unlimited';
        const used = this.formatCost(a.usedUsd || 0);
        const freeLine = free.limit != null ? ('free RPD ' + free.used + '/' + free.limit + ' (left ' + free.remaining + ')') : '';
        lines.push('  ' + a.label + ': ' + rem + ' / ' + lim + '  (used ' + used + ')' + (a.isFreeTier ? ' [free]' : ''));
        if (freeLine) lines.push('    ' + freeLine);
      }
      lines.push('  {gray-fg}reset 00:00 UTC = 08:00 TW{/gray-fg}');
    }
    return this.fillScreen(lines);
  }

  renderProjects() {
    const projects = this.data.projects || [];
    const t = this.t.bind(this);
    if (projects.length === 0) return '{center}' + t('noData') + '{/center}';

    const lines = ['{center}{bold}\u2501\u2501\u2501 ' + t('projects') + ' \u2501\u2501\u2501{/bold}{/center}', ''];
    lines.push('{bold}' + t('projectHeader') + '{/bold}');
    lines.push('{gray}\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500{/gray}');

    for (const p of projects.slice(0, 50)) {
      const name = p.name.length > 43 ? p.name.slice(0, 40) + '...' : p.name;
      const tokens = this.formatNumber(p.tokens?.total || 0);
      const cost = this.formatCost(p.cost || 0);
      const sessions = (p.mainSessionCount || 0) + '/' + (p.sessionCount || 0);
      const namePad = name.padEnd(45);
      const sessPad = sessions.padStart(10);
      const tokPad = this.formatNumber(p.tokens?.total || 0).padStart(18);
      const costPad = this.formatCost(p.cost || 0).padStart(14);
      lines.push(namePad + ' ' + sessPad + ' ' + tokPad + ' ' + costPad);
    }

    if (projects.length > 50) {
      lines.push('');
      lines.push('{gray}... ' + t('noData') + ' ' + (projects.length - 50) + ' ' + t('projects') + '{/gray}');
    }

    return this.fillScreen(lines);
  }

  renderModels() {
    const models = this.data.models || [];
    const t = this.t.bind(this);
    if (models.length === 0) return '{center}' + t('noData') + '{/center}';

    const lines = ['{center}{bold}\u2501\u2501\u2501 ' + t('models') + ' \u2501\u2501\u2501{/bold}{/center}', ''];
    lines.push('{bold}' + t('modelHeader') + '{/bold}');
    lines.push('{gray}\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500{/gray}');

    for (const m of models.slice(0, 30)) {
      const name = m.name.length > 38 ? m.name.slice(0, 35) + '...' : m.name;
      const provider = (m.provider || (m.name.includes('/') ? m.name.split('/')[0] : 'unknown')).slice(0, 12);
      const tokens = this.formatNumber(m.tokens?.total || m.tokens || 0);
      const cost = this.formatCost(m.cost || 0);
      const speed = m.speed ? m.speed.toFixed(1) + ' tok/s' : '\u2014';
      const namePad = name.padEnd(40);
      const provPad = provider.padEnd(14);
      const tokPad = tokens.padStart(18);
      const costPad = cost.padStart(12);
      const speedPad = speed.padStart(10);
      lines.push(namePad + ' ' + provPad + ' ' + tokPad + ' ' + costPad + ' ' + speedPad);
    }

    return this.fillScreen(lines);
  }

  renderTrend() {
    const trend = this.data.trend;
    const t = this.t.bind(this);
    if (!trend || !trend.labels || !trend.labels.length) {
      return '{center}' + t('noData') + '{/center}';
    }

    const labels = trend.labels;
    const input = trend.input || [];
    const output = trend.output || [];
    const reasoning = trend.reasoning || [];
    const cache = trend.cacheRead || [];
    const cost = trend.cost || [];

    const height = this.getContentHeight() - 4;
    const width = this.getContentWidth();
    const chartHeight = Math.max(1, Math.floor(height / 4) - 2);

    let out = '{center}{bold}\u2501\u2501\u2501 ' + t('trend') + ' \u2501\u2501\u2501{/bold}{/center}\n\n';

    const maxInOut = Math.max(...labels.map((_, i) => Math.max(input[i] || 0, output[i] || 0)), 1);
    let inOutChart = [];
    inOutChart.push('{bold}' + t('input') + ' (' + this.formatNumber(input[input.length - 1] || 0) + ') + ' + t('output') + ' (' + this.formatNumber(output[output.length - 1] || 0) + ') today, max: ' + this.formatNumber(maxInOut) + '{/bold}');
    for (let row = chartHeight - 1; row >= 0; row--) {
      let line = '';
      const threshold = (row / chartHeight) * maxInOut;
      for (let i = 0; i < width; i++) {
        const idx = Math.floor(i * labels.length / width);
        const inVal = input[idx] || 0;
        const outVal = output[idx] || 0;
        if (inVal >= threshold && outVal >= threshold) line += '{magenta-fg}\u2588{/}';
        else if (inVal >= threshold) line += '{cyan-fg}\u2588{/}';
        else if (outVal >= threshold) line += '{green-fg}\u2588{/}';
        else line += ' ';
      }
      inOutChart.push(line);
    }
    out += inOutChart.join('\n') + '\n';

    const renderChart = (data, label, color, maxVal) => {
      if (maxVal <= 0) return '{gray}(no data){/gray}\n';
      let lines = [];
      const todayVal = data[data.length - 1] || 0;
      lines.push('{bold}' + label + ': ' + this.formatNumber(todayVal) + ' (today, max: ' + this.formatNumber(maxVal) + '){/bold}');
      for (let row = chartHeight - 1; row >= 0; row--) {
        let line = '';
        const threshold = (row / chartHeight) * maxVal;
        for (let i = 0; i < width; i++) {
          const idx = Math.floor(i * labels.length / width);
          const val = data[idx] || 0;
          if (val >= threshold) line += '{' + color + '-fg}\u2588{/}';
          else line += ' ';
        }
        lines.push(line);
      }
      return lines.join('\n');
    };

    const maxReasoning = Math.max(...reasoning, 1);
    const maxCache = Math.max(...cache, 1);
    const maxCost = Math.max(...cost, 1);
    out += renderChart(reasoning, t('reasoning') + ' (tool)', 'tool', maxReasoning) + '\n';
    out += renderChart(cache, t('cacheRead') + ' (yellow)', 'yellow', maxCache) + '\n';
    out += renderChart(cost, t('cost') + ' (red)', 'red', maxCost) + '\n';

    let xAxis = '';
    const labelStep = Math.max(1, Math.ceil(width / 20));
    for (let i = 0; i < width; i++) {
      if (i % Math.ceil(width / 20) === 0) {
        const idx = Math.floor(i * labels.length / width);
        xAxis += (labels[idx] || ' ').padEnd(Math.ceil(width / 20), ' ').slice(0, Math.ceil(width / 20));
      } else {
        xAxis += ' ';
      }
    }
    out += '{gray}' + xAxis + '{/gray}\n';

    const firstDate = trend.dates ? trend.dates[0] : labels[0];
    const lastDate = trend.dates ? trend.dates[trend.dates.length - 1] : labels[labels.length - 1];
    const totalToday = (input[input.length-1]||0) + (output[output.length-1]||0) + (reasoning[reasoning.length-1]||0) + (cache[cache.length-1]||0);
    out += '\n{gray}Range: ' + firstDate + ' \u2192 ' + lastDate + '  (' + labels.length + ' days){/gray}\n';
    out += '{bold}' + t('today') + ':{/bold} Input: ' + this.formatNumber(input[input.length - 1] || 0) + ' | Output: ' + this.formatNumber(output[output.length - 1] || 0) + ' | Reasoning: ' + this.formatNumber(reasoning[reasoning.length - 1] || 0) + ' | Cache: ' + this.formatNumber(cache[cache.length - 1] || 0) + ' | Total: ' + this.formatNumber(totalToday) + ' | Cost: ' + this.formatCost(cost[cost.length - 1] || 0);

    return out;
  }
  renderHeatmap() {
    const trend = this.data.trend;
    const t = this.t.bind(this);
    if (!trend || !trend.dates || !trend.dates.length) {
      return '{center}' + t('noData') + '{/center}';
    }

    const dates = trend.dates;
    const input = trend.input || [];
    const cache = trend.cacheRead || [];
    const vals = dates.map((d, i) => (input[i] || 0) + (cache[i] || 0));
    const max = Math.max(1, ...vals);

    const firstDate = new Date(dates[0]);
    const lead = firstDate.getDay();
    const cells = Array(lead).fill(null);
    dates.forEach((d, i) => cells.push({ date: d, value: vals[i] }));

    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    while (weeks[weeks.length - 1]?.length < 7) weeks[weeks.length - 1].push(null);

    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    let out = '{center}{bold}\u2501\u2501\u2501 ' + t('heatmap') + ' \u2501\u2501\u2501{/bold}{/center}\n\n';
    
    let monthHeader = '      ';
    let lastMonth = -1;
    for (let w = 0; w < weeks.length; w++) {
      const firstCell = weeks[w].find(c => c);
      if (firstCell) {
        const m = new Date(firstCell.date).getMonth();
        if (m !== lastMonth) {
          monthHeader += monthNames[m].padStart(7, ' ');
          lastMonth = m;
        } else {
          monthHeader += '       ';
        }
      } else {
        monthHeader += '       ';
      }
    }
    out = '{gray}' + monthHeader + '{/gray}\n';

    const dow = [t('sun') || 'Sun', t('mon') || 'Mon', t('tue') || 'Tue', t('wed') || 'Wed', t('thu') || 'Thu', t('fri') || 'Fri', t('sat') || 'Sat'];
    for (let d = 0; d < 7; d++) {
      let line = '{bold}' + dow[d].padEnd(4) + '{/bold} ';
      for (let w = 0; w < weeks.length; w++) {
        const cell = weeks[w][d];
        if (!cell) {
          line += '  \u00B7  ';
        } else {
          const level = this.getHeatLevel(cell.value, max);
          const color = this.getHeatColor(level);
          const char = level === 0 ? '\u00B7' : level <= 4 ? '\u2591' : level <= 8 ? '\u2592' : level <= 12 ? '\u2593' : '\u2588';
          line += '{' + color + '-fg}' + char + '  {/}';
        }
      }
      out += line + '\n';
    }

    out += '\n{gray}Less  {cyan-fg}\u00B7\u00B7{/}{green-fg}\u2591\u2591{/}{yellow-fg}\u2592\u2592{/}{magenta-fg}\u2593\u2593{/}{red-fg}\u2588\u2588{/}  More  (max: ' + this.formatNumber(max) + '){/gray}';
    return out;
  }

  getHeatLevel(value, max) {
    if (!value || value <= 0) return 0;
    const r = value / max;
    if (r >= 0.95) return 20;
    if (r >= 0.90) return 19;
    if (r >= 0.85) return 18;
    if (r >= 0.80) return 17;
    if (r >= 0.75) return 16;
    if (r >= 0.70) return 15;
    if (r >= 0.65) return 14;
    if (r >= 0.60) return 13;
    if (r >= 0.55) return 12;
    if (r >= 0.50) return 11;
    if (r >= 0.45) return 10;
    if (r >= 0.40) return 9;
    if (r >= 0.35) return 9;
    if (r >= 0.30) return 8;
    if (r >= 0.25) return 7;
    if (r >= 0.20) return 6;
    if (r >= 0.15) return 5;
    if (r >= 0.10) return 4;
    if (r >= 0.05) return 3;
    if (r >= 0.02) return 2;
    return 1;
  }

  getHeatColor(level) {
    if (level === 0) return 'gray';
    if (level <= 4) return 'blue';
    if (level <= 8) return 'cyan';
    if (level <= 12) return 'green';
    if (level <= 16) return 'yellow';
    return 'red';
  }

  formatNumber(n) {
    if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
    return String(n);
  }

  formatCost(c) {
    if (c == null) return '\u2014';
    if (c >= 1e6) return '$' + (c / 1e6).toFixed(2) + 'M';
    if (c >= 1e3) return '$' + (c / 1e3).toFixed(2) + 'K';
    return '$' + c.toFixed(2);
  }

  escape(str) {
    return String(str).replace(/[{}]/g, '');
  }

  log(msg) {
    const time = new Date().toLocaleTimeString();
    console.log('[' + time + '] ' + this.escape(msg));
  }

  getContentWidth() {
    const mainWidth = this.layout.main.width;
    return typeof mainWidth === 'number' ? mainWidth - 2 : this.screen.width - 4;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  shutdown() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.serverProcess) this.serverProcess.kill();
    this.screen.destroy();
    process.exit(0);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const port = parseInt(process.env.OC_PORT || '4868', 10);
  
  const webOnly = args.includes('--web') || args.includes('-w');
  const bothMode = args.includes('--both') || args.includes('-b');
  
  if (webOnly) {
    require('./server.js');
  } else if (bothMode) {
    const tui = new TUIServer({ port });
    tui.start();
  } else {
    const tui = new TUIServer({ port });
    tui.start();
  }
}

module.exports = { TUIServer };