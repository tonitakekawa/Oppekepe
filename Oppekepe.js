// Oppekepe.js — FSM 2D sketch (p5.js)

let fsm;
let mode             = 'normal'; // 'normal' | 'add_node' | 'add_edge'
let selectedNodeIds  = new Set();
let selectedEdgeIds  = new Set();
let edgeFromId       = null;
let _dragAnchorId    = null;
let _dragStartPos    = new Map(); // nodeId -> {x,y} at drag start
let _dragStartMouse  = { x: 0, y: 0 };
let _dragMoved       = false;
let _availCache = [];
let _edgeLabelPos = new Map(); // transitionId -> {x, y}

// pan (viewport offset)
let panX = 0, panY = 0;
let _panStartX = 0, _panStartY = 0;
let _panBase = { x: 0, y: 0 };
let _panning = false;

// action execution
let _actionSerial  = 0;
let _stateTokens   = new Map(); // stateId -> serial
let _busyStates    = new Set();

const NODE_R = 32;
const GRID   = 40;
const C = {
  bg:         '#0a0a14',
  grid:       '#111122',
  node:       '#4a90d9',
  nodeActive: '#00ff88',
  nodeSel:    '#ffd700',
  nodeInit:   '#ff9933',
  edge:       '#7a7a9a',
  edgeAvail:  '#00ff88',
  edgeFrom:   '#88aaff',
  label:      '#f0f4ff',
  edgeLabel:  '#c8d8ff',
};

// ===== p5.js lifecycle =====

function setup() {
  const cnv = createCanvas(windowWidth, windowHeight);
  cnv.elt.addEventListener('contextmenu', e => e.preventDefault());

  fsm = new FSM();

  const saved = localStorage.getItem('oppekepe_fsm');
  let loaded = false;
  if (saved) {
    try { loaded = fsm.fromJSON(saved); } catch (_) {}
  }
  if (!loaded) loadDefault2D();

  bindFSM();
  setupToolbar();
  refreshPanel();
}

function draw() {
  background(C.bg);
  _availCache = fsm.getAvailableTransitions().map(t => t.id);

  translate(panX, panY);

  drawGrid();

  for (const t of fsm.transitions.values()) drawEdge(t);

  // edge-in-progress line
  if (edgeFromId !== null) {
    const s = fsm.states.get(edgeFromId);
    if (s) {
      stroke(C.edgeFrom);
      strokeWeight(1.5);
      drawingContext.setLineDash([6, 4]);
      const wp = screenToWorld(mouseX, mouseY);
      line(s.position.x, s.position.y, wp.x, wp.y);
      drawingContext.setLineDash([]);
    }
  }

  for (const s of fsm.states.values()) drawNode(s);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// ===== Coordinate helpers =====

// screen → world (accounts for pan)
function screenToWorld(sx, sy) {
  return { x: sx - panX, y: sy - panY };
}

// ===== Grid =====

function drawGrid() {
  stroke(C.grid);
  strokeWeight(1);
  // offset grid so it tiles infinitely with pan
  const ox = ((-panX) % GRID + GRID) % GRID;
  const oy = ((-panY) % GRID + GRID) % GRID;
  for (let x = -ox; x < width  - panX; x += GRID) line(x, -panY, x, height - panY);
  for (let y = -oy; y < height - panY; y += GRID) line(-panX, y, width - panX, y);
}

// ===== Node =====

function drawNode(s) {
  const x = s.position.x, y = s.position.y;
  const active  = fsm.isStateActive(s.id);
  const initial = fsm.isInitialState(s.id);
  const sel     = selectedNodeIds.has(s.id);
  const isFrom  = edgeFromId === s.id;

  if (active) {
    noStroke();
    fill(0, 255, 136, 20 + 12 * sin(frameCount * 0.07));
    ellipse(x, y, (NODE_R + 18) * 2);
  }

  if (sel || isFrom) {
    noFill();
    stroke(isFrom ? C.edgeFrom : C.nodeSel);
    strokeWeight(2.5);
    ellipse(x, y, (NODE_R + 9) * 2);
  }

  if (initial) {
    fill(C.nodeInit);
    noStroke();
    triangle(x, y + NODE_R + 17, x - 8, y + NODE_R + 7, x + 8, y + NODE_R + 7);
  }

  const col = active ? C.nodeActive : sel ? C.nodeSel : C.node;
  fill(col);
  stroke(255, 255, 255, active ? 200 : 120);
  strokeWeight(active ? 2 : 1);
  ellipse(x, y, NODE_R * 2);

  noStroke();
  fill(active ? '#051a0f' : C.label);
  textAlign(CENTER, CENTER);
  textSize(11);
  text(s.name, x, y);
}

// ===== Edge =====

function drawEdge(t) {
  const from = fsm.states.get(t.fromId);
  const to   = fsm.states.get(t.toId);
  if (!from || !to) return;

  const avail = _availCache.includes(t.id);
  const col   = avail ? C.edgeAvail : C.edge;
  stroke(col);
  strokeWeight(avail ? 2 : 1.5);
  noFill();

  if (t.fromId === t.toId) { drawSelfLoop(t, from, col); return; }

  const fx = from.position.x, fy = from.position.y;
  const tx = to.position.x,   ty = to.position.y;
  const dx = tx - fx, dy = ty - fy;
  const len = Math.sqrt(dx*dx + dy*dy) || 1;
  const nx = dx/len, ny = dy/len;

  const sx = fx + nx * (NODE_R + 5),   sy = fy + ny * (NODE_R + 5);
  const ex = tx - nx * (NODE_R + 20),  ey = ty - ny * (NODE_R + 20);
  const mx = (sx + ex) / 2,            my = (sy + ey) / 2;
  const cx = mx + (-ny) * 50,          cy = my + nx  * 50;

  bezier(sx, sy, cx, cy, cx, cy, ex, ey);
  drawArrow(ex, ey, norm2(ex - cx, ey - cy), col);

  const lx = 0.25*sx + 0.5*cx + 0.25*ex;
  const ly = 0.25*sy + 0.5*cy + 0.25*ey;
  _edgeLabelPos.set(t.id, { x: lx, y: ly });

  fill(t.trigger ? C.edgeLabel : '#444466'); noStroke();
  textAlign(CENTER, CENTER); textSize(11);
  text(t.trigger || '—', lx, ly - 14);
}

function drawSelfLoop(t, s, col) {
  const x = s.position.x, y = s.position.y;
  const x1 = x + NODE_R*0.6,  y1 = y - NODE_R*0.65;
  const x2 = x - NODE_R*0.6,  y2 = y - NODE_R*0.65;
  const c1x = x + NODE_R + 60, c1y = y - NODE_R - 55;
  const c2x = x - NODE_R - 60, c2y = y - NODE_R - 55;

  bezier(x1, y1, c1x, c1y, c2x, c2y, x2, y2);
  drawArrow(x2, y2, norm2(x2 - c2x, y2 - c2y), col);

  const lx = x;
  const ly = lerp(lerp(y1, c1y, 0.5), lerp(c1y, y2, 0.5), 0.5) - 14;
  _edgeLabelPos.set(t.id, { x: lx, y: ly });

  fill(t.trigger ? C.edgeLabel : '#444466'); noStroke();
  textAlign(CENTER, CENTER); textSize(11);
  text(t.trigger || '—', lx, ly);
}

function drawArrow(tipX, tipY, dir, col) {
  const size = 10;
  fill(col); stroke(col); strokeWeight(1);
  const bx = tipX - dir.x*size, by = tipY - dir.y*size;
  triangle(tipX, tipY,
    bx + dir.y*size*0.45, by - dir.x*size*0.45,
    bx - dir.y*size*0.45, by + dir.x*size*0.45);
}

function norm2(dx, dy) {
  const len = Math.sqrt(dx*dx + dy*dy) || 1;
  return { x: dx/len, y: dy/len };
}

// ===== Hit detection =====

function getNodeAt(px, py) {
  for (const s of fsm.states.values()) {
    const dx = px - s.position.x, dy = py - s.position.y;
    if (dx*dx + dy*dy < NODE_R*NODE_R) return s.id;
  }
  return null;
}

function getEdgeAt(px, py) {
  for (const [id, pos] of _edgeLabelPos) {
    if (!fsm.transitions.has(id)) continue;
    if (Math.abs(px - pos.x) < 48 && Math.abs(py - pos.y) < 18) return id;
  }
  return null;
}

// ===== Mouse events =====

function mousePressed(event) {
  if (event && event.target.tagName !== 'CANVAS') return;
  if (mouseButton === RIGHT) return false;

  const wp    = screenToWorld(mouseX, mouseY);
  const shift = event?.shiftKey || false;

  // ── add_node mode ──
  if (mode === 'add_node') {
    if (!getNodeAt(wp.x, wp.y)) {
      const name = window.prompt('状態名を入力');
      if (name?.trim()) {
        fsm.addState(name.trim(), { x: wp.x, y: wp.y, z: 0 });
        showToast('ノードを追加しました');
        setMode('normal'); // ③ 追加後にノーマルへ戻る
      }
    }
    return false;
  }

  // ── add_edge mode ──
  if (mode === 'add_edge') {
    const nodeId = getNodeAt(wp.x, wp.y);
    if (edgeFromId === null) {
      if (nodeId) {
        edgeFromId = nodeId;
        const name = fsm.states.get(nodeId)?.name;
        setHint(`「${name}」からエッジを引く — 接続先ノードをクリック / ESC でキャンセル`);
      }
    } else {
      if (nodeId) {
        const trigger = window.prompt('エッジ名を入力（空白で無名エッジ）');
        if (trigger !== null) { // null = キャンセル、空文字 = 無名エッジ
          fsm.addTransition(edgeFromId, nodeId, trigger.trim());
          showToast('エッジを追加しました');
          setMode('normal'); // ③ 追加後にノーマルへ戻る
        }
        edgeFromId = null;
        setHint('エッジ追加モード — 始点ノードをクリック / ESC でキャンセル');
      }
    }
    return false;
  }

  // ── normal mode ──
  const nodeId = getNodeAt(wp.x, wp.y);
  if (nodeId) {
    _dragAnchorId = nodeId;
    _dragMoved    = false;
    _dragStartMouse = { x: wp.x, y: wp.y };
    // capture start positions (this node + all already-selected nodes if shift)
    _dragStartPos.clear();
    const dragSet = selectedNodeIds.has(nodeId) ? selectedNodeIds : new Set([nodeId]);
    for (const id of dragSet) {
      const s = fsm.states.get(id);
      if (s) _dragStartPos.set(id, { x: s.position.x, y: s.position.y });
    }
    return false;
  }

  const edgeId = getEdgeAt(wp.x, wp.y);
  if (edgeId) {
    if (shift) {
      // Shift+click edge → toggle selection
      if (selectedEdgeIds.has(edgeId)) selectedEdgeIds.delete(edgeId);
      else selectedEdgeIds.add(edgeId);
      refreshPanel();
    } else {
      // plain click edge → fire transition
      selectedEdgeIds.clear();
      const t = fsm.transitions.get(edgeId);
      if (t) {
        const ok = fsm.fire(t.trigger);
        if (ok) {
          const names = fsm.getActiveStateIds()
            .map(id => fsm.states.get(id)?.name).filter(Boolean);
          showToast(`→ ${names.join(', ')}`);
        } else {
          showToast('遷移できません');
        }
      }
    }
    return false;
  }

  // click empty → start pan, clear selection
  _panning   = true;
  _panStartX = mouseX;
  _panStartY = mouseY;
  _panBase   = { x: panX, y: panY };
  if (!shift) { selectedNodeIds.clear(); selectedEdgeIds.clear(); refreshPanel(); }
  return false;
}

function mouseDragged(event) {
  if (event && event.target.tagName !== 'CANVAS') return;

  if (_dragAnchorId) {
    _dragMoved = true;
    const wp = screenToWorld(mouseX, mouseY);
    const ddx = wp.x - _dragStartMouse.x;
    const ddy = wp.y - _dragStartMouse.y;
    for (const [id, start] of _dragStartPos) {
      fsm.moveState(id, { x: start.x + ddx, y: start.y + ddy, z: 0 });
    }
    return;
  }

  if (_panning) {
    panX = _panBase.x + (mouseX - _panStartX);
    panY = _panBase.y + (mouseY - _panStartY);
    document.body.style.cursor = 'grabbing';
  }
}

function mouseReleased(event) {
  if (event && event.target.tagName !== 'CANVAS') return;
  const shift = event?.shiftKey || false;

  if (_dragAnchorId && !_dragMoved && mode === 'normal') {
    const nodeId = _dragAnchorId;
    if (shift) {
      // Shift+click → toggle node selection
      if (selectedNodeIds.has(nodeId)) selectedNodeIds.delete(nodeId);
      else selectedNodeIds.add(nodeId);
    } else {
      // plain click → select only this, activate state
      selectedNodeIds = new Set([nodeId]);
      selectedEdgeIds.clear();
      fsm.transitionToState(nodeId);
      showToast(`→ ${fsm.states.get(nodeId)?.name}`);
    }
    refreshPanel();
  }

  _dragAnchorId = null;
  _dragMoved    = false;
  _panning      = false;
  document.body.style.cursor = '';
}

function doubleClicked(event) {
  if (event && event.target.tagName !== 'CANVAS') return;
  if (mode !== 'normal') return;
  const wp = screenToWorld(mouseX, mouseY);
  if (getNodeAt(wp.x, wp.y)) return;
  const name = window.prompt('状態名を入力');
  if (name?.trim()) {
    fsm.addState(name.trim(), { x: wp.x, y: wp.y, z: 0 });
    showToast('ノードを追加しました');
  }
}

function keyPressed() {
  if (keyCode === ESCAPE) { exitMode(); return; }
  if (document.activeElement.tagName === 'TEXTAREA' ||
      document.activeElement.tagName === 'INPUT') return;
  if (key === 'a' || key === 'A') setMode(mode === 'add_node' ? 'normal' : 'add_node');
  if (key === 'e' || key === 'E') setMode(mode === 'add_edge' ? 'normal' : 'add_edge');
  if (keyCode === DELETE || keyCode === BACKSPACE) deleteSelected();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// ===== Mode management =====

function setMode(m) {
  mode = m;
  edgeFromId = null;

  document.getElementById('btn-add-node').classList.toggle('active', m === 'add_node');
  document.getElementById('btn-add-edge').classList.toggle('active', m === 'add_edge');

  if (m === 'add_node') {
    setHint('ノード追加モード — キャンバスをクリック / ESC でキャンセル');
  } else if (m === 'add_edge') {
    setHint('エッジ追加モード — 始点ノードをクリック / ESC でキャンセル');
  } else {
    setHint('クリック: 選択/実行 &nbsp;|&nbsp; Shift+クリック: 複数選択 &nbsp;|&nbsp; ドラッグ: 移動/視点 &nbsp;|&nbsp; A: ノード追加 &nbsp;|&nbsp; E: エッジ追加 &nbsp;|&nbsp; Del: 削除');
  }
}

function deleteSelected() {
  const nodeCount = selectedNodeIds.size, edgeCount = selectedEdgeIds.size;
  if (!nodeCount && !edgeCount) return;
  const label = [
    nodeCount ? `ノード${nodeCount}個` : '',
    edgeCount ? `エッジ${edgeCount}個` : '',
  ].filter(Boolean).join('・');
  if (!confirm(`${label}を削除しますか？`)) return;
  for (const id of [...selectedEdgeIds]) fsm.removeTransition(id);
  for (const id of [...selectedNodeIds]) fsm.removeState(id);
  selectedNodeIds.clear();
  selectedEdgeIds.clear();
  refreshPanel();
}

function exitMode() {
  setMode('normal');
}

// ===== Right panel (Inspector) =====

function refreshPanel() {
  const panel = document.getElementById('panel');
  const totalSel = selectedNodeIds.size + selectedEdgeIds.size;

  // ── multi-selection view ──
  if (totalSel > 1) {
    panel.style.display = 'block';
    document.getElementById('panel-name-text').textContent =
      [selectedNodeIds.size ? `ノード ${selectedNodeIds.size}個` : '',
       selectedEdgeIds.size ? `エッジ ${selectedEdgeIds.size}個` : '']
      .filter(Boolean).join(' + ') + ' 選択中';
    document.getElementById('panel-badge-initial').style.display = 'none';
    document.getElementById('panel-badge-active').style.display  = 'none';
    document.getElementById('panel-actions').textContent = '';
    document.getElementById('panel-transitions').innerHTML = '';
    document.getElementById('pb-rename').style.display   = 'none';
    document.getElementById('pb-edge').style.display     = 'none';
    document.getElementById('pb-initial').style.display  = 'none';
    document.getElementById('pb-action-edit').style.display = 'none';
    document.getElementById('pb-delete').style.display   = '';
    document.getElementById('pb-delete').style.gridColumn = '1 / -1';
    document.getElementById('pb-delete').onclick = () => deleteSelected();
    return;
  }

  // restore button visibility
  for (const id of ['pb-rename','pb-edge','pb-initial','pb-action-edit','pb-delete']) {
    document.getElementById(id).style.display = '';
  }
  document.getElementById('pb-delete').style.gridColumn = '';

  // ── single node or active state view ──
  const id = [...selectedNodeIds][0] || fsm.getActiveStateIds()[0] || null;
  if (!id) { panel.style.display = 'none'; return; }

  const s = fsm.states.get(id);
  if (!s) { panel.style.display = 'none'; return; }

  panel.style.display = 'block';

  document.getElementById('panel-name-text').textContent = s.name;
  document.getElementById('panel-badge-initial').style.display = fsm.isInitialState(id) ? '' : 'none';
  document.getElementById('panel-badge-active').style.display  = fsm.isStateActive(id)  ? '' : 'none';

  const actEl = document.getElementById('panel-actions');
  if (!s.actions?.length) {
    actEl.textContent = 'アクション未設定';
    actEl.style.whiteSpace = '';
  } else {
    actEl.textContent = s.actions.map(describeAction).join('\n');
    actEl.style.whiteSpace = 'pre';
  }

  const transEl = document.getElementById('panel-transitions');
  transEl.innerHTML = '';
  const outgoing = [...fsm.transitions.values()].filter(t => t.fromId === id);
  if (outgoing.length) {
    const sec = document.createElement('div');
    sec.style.cssText = 'font-size:10px;color:#5566aa;margin:8px 0 5px;letter-spacing:.05em';
    sec.textContent = 'TRANSITIONS';
    transEl.appendChild(sec);
    for (const t of outgoing) {
      const toName = fsm.states.get(t.toId)?.name || '?';
      const btn = document.createElement('button');
      btn.textContent = `${t.trigger} → ${toName}`;
      btn.onclick = () => {
        const ok = fsm.fire(t.trigger);
        if (ok) {
          const names = fsm.getActiveStateIds()
            .map(sid => fsm.states.get(sid)?.name).filter(Boolean);
          showToast(`→ ${names.join(', ')}`);
          const nextId = fsm.getActiveStateIds()[0];
          if (nextId) { selectedNodeIds = new Set([nextId]); refreshPanel(); }
        } else {
          showToast('遷移できません');
        }
      };
      transEl.appendChild(btn);
    }
  }

  document.getElementById('pb-rename').onclick = () => {
    const name = window.prompt('新しい状態名', s.name);
    if (name?.trim()) { fsm.renameState(id, name.trim()); refreshPanel(); }
  };
  document.getElementById('pb-edge').onclick = () => {
    setMode('add_edge');
    edgeFromId = id;
    setHint(`「${s.name}」からエッジを引く — 接続先ノードをクリック / ESC でキャンセル`);
  };
  document.getElementById('pb-initial').onclick = () => {
    fsm.toggleInitialState(id);
    refreshPanel();
  };
  document.getElementById('pb-delete').onclick = () => {
    if (!confirm(`「${s.name}」を削除しますか？`)) return;
    fsm.removeState(id);
    selectedNodeIds.delete(id);
    refreshPanel();
  };
  document.getElementById('pb-action-edit').onclick = () => showActionEditor(id);
}

function describeAction(a) {
  if (a.type === 'print')   return `• print: ${a.text}`;
  if (a.type === 'wait')    return `• wait: ${a.durationMs}ms`;
  if (a.type === 'message') return `• message: ${a.text}`;
  return `• ${a.type}`;
}

// ===== FSM bindings =====

function bindFSM() {
  const save = () => localStorage.setItem('oppekepe_fsm', fsm.toJSON());

  ['stateAdded','stateRemoved','stateRenamed','statePositionChanged',
   'transitionAdded','transitionRemoved','triggerRenamed',
   'initialStatesChanged','stateActionChanged','activeStatesChanged','fsmReplaced'
  ].forEach(ev => fsm.on(ev, save));

  fsm.on('activeStatesChanged', ({ prevIds = [], nextIds = [] }) => {
    const prevSet = new Set(prevIds), nextSet = new Set(nextIds);
    for (const id of prevIds) {
      if (!nextSet.has(id)) { _stateTokens.delete(id); _busyStates.delete(id); }
    }
    for (const id of nextIds) {
      if (!prevSet.has(id)) runStateActions(id);
    }
    refreshPanel();
  });

  fsm.on('fsmReplaced', () => {
    cancelAllActions();
    _edgeLabelPos.clear();
    selectedNodeIds.clear();
    selectedEdgeIds.clear();
    refreshPanel();
  });
  fsm.on('transitionRemoved', ({ id }) => _edgeLabelPos.delete(id));
}

// ===== Toolbar =====

function setupToolbar() {
  document.getElementById('btn-add-node').onclick = () => {
    setMode(mode === 'add_node' ? 'normal' : 'add_node');
  };
  document.getElementById('btn-add-edge').onclick = () => {
    setMode(mode === 'add_edge' ? 'normal' : 'add_edge');
  };
  document.getElementById('btn-run').onclick = () => {
    cancelAllActions();
    fsm.start();
    const first = fsm.getActiveStateIds()[0];
    selectedNodeIds = first ? new Set([first]) : new Set();
    selectedEdgeIds.clear();
    showToast('実行しました');
    refreshPanel();
  };
  document.getElementById('btn-reset').onclick = () => {
    cancelAllActions();
    fsm.reset();
    selectedNodeIds.clear();
    selectedEdgeIds.clear();
    refreshPanel();
    showToast('リセットしました');
  };
  document.getElementById('btn-clear').onclick = () => {
    if (!confirm('すべての状態・遷移を削除しますか？')) return;
    exitMode();
    [...fsm.states.keys()].forEach(id => fsm.removeState(id));
    selectedId = null;
    showToast('クリアしました');
  };
  document.getElementById('btn-export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([fsm.toJSON()], { type: 'application/json' }));
    a.download = 'oppekepe.json';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('書き出しました');
  };
  document.getElementById('btn-import-label').onclick = () => {
    document.getElementById('btn-import').click();
  };
  document.getElementById('btn-import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const ok = fsm.fromJSON(await file.text());
    if (ok) { exitMode(); normalizePositionsIfNeeded(); showToast('読み込みました'); }
    else    { showToast('読み込み失敗'); }
    e.target.value = '';
  };
}

// ===== Helpers =====

function normalizePositionsIfNeeded() {
  const states = [...fsm.states.values()];
  if (!states.length) return;
  const maxDim = states.reduce(
    (m, s) => Math.max(m, Math.abs(s.position.x), Math.abs(s.position.y), Math.abs(s.position.z||0)), 0);
  if (maxDim >= 50) return;

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of states) {
    minX = Math.min(minX, s.position.x); maxX = Math.max(maxX, s.position.x);
    minZ = Math.min(minZ, s.position.z||0); maxZ = Math.max(maxZ, s.position.z||0);
  }
  const scale = Math.min((width*0.65)/(maxX-minX||1), (height*0.65)/(maxZ-minZ||1), 120);
  const offX = width/2  - ((minX+maxX)/2)*scale;
  const offY = height/2 - ((minZ+maxZ)/2)*scale;
  for (const s of states) {
    fsm.moveState(s.id, { x: s.position.x*scale+offX, y: (s.position.z||0)*scale+offY, z: 0 });
  }
}

let _toastTimer;
function showToast(msg, ms = 1800) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function setHint(html) {
  document.getElementById('hint').innerHTML = html;
}

// ===== Default layout =====

function loadDefault2D() {
  const cx = windowWidth/2, cy = windowHeight/2, sp = 145;

  const s0 = fsm.addState('未着手',   { x: cx-sp*2, y: cy,    z: 0 });
  const s1 = fsm.addState('設計中',   { x: cx-sp,   y: cy-95, z: 0 });
  const s2 = fsm.addState('実装中',   { x: cx-sp,   y: cy+95, z: 0 });
  const s3 = fsm.addState('テスト中', { x: cx+sp,   y: cy,    z: 0 });
  const s4 = fsm.addState('完了',     { x: cx+sp*2, y: cy,    z: 0 });

  fsm.setStateActions(s0, [{ type: 'print', text: '要件を確認し、着手ポイントを決める' }]);
  fsm.setStateActions(s1, [
    { type: 'print', text: '仕様を詰め、構造を整理する' },
    { type: 'wait',  durationMs: 800 },
  ]);
  fsm.setStateActions(s2, [{ type: 'print', text: '実装を進める' }]);
  fsm.setStateActions(s3, [{ type: 'print', text: '動作確認を行う' }]);
  fsm.setStateActions(s4, [{ type: 'print', text: '成果を確認し、次を整理する' }]);

  fsm.addTransition(s0, s1, '開始');
  fsm.addTransition(s1, s2, '設計確定');
  fsm.addTransition(s1, s1, '仕様変更');
  fsm.addTransition(s2, s3, 'ビルド成功');
  fsm.addTransition(s2, s1, '設計見直し');
  fsm.addTransition(s3, s4, '全テスト通過');
  fsm.addTransition(s3, s2, 'バグ発見');
  fsm.addTransition(s3, s1, '仕様崩壊');
  fsm.addTransition(s4, s1, '機能追加');

  fsm.setInitialState(s0);
}

// ===== Action execution engine =====

function cancelAllActions() {
  _actionSerial++;
  _stateTokens.clear();
  _busyStates.clear();
}

async function runStateActions(stateId) {
  const state = fsm.states.get(stateId);
  if (!state || !state.actions?.length) return;

  const token = ++_actionSerial;
  _stateTokens.set(stateId, token);
  _busyStates.add(stateId);

  for (const action of state.actions) {
    if (_stateTokens.get(stateId) !== token || !fsm.isStateActive(stateId)) return;
    const result = await executeAction(action, stateId, token);
    if (result === 'cancelled' || result === 'transitioned') return;
  }

  _busyStates.delete(stateId);

  // ② アクション完了後、「完了」または「Finish」トリガーがあれば自動遷移
  if (_stateTokens.get(stateId) === token && fsm.isStateActive(stateId)) {
    for (const trigger of ['完了', 'Finish', 'finish']) {
      if (fsm.fire(trigger)) break;
    }
  }
}

async function executeAction(action, stateId, token) {
  if (_stateTokens.get(stateId) !== token || !fsm.isStateActive(stateId)) return 'cancelled';

  if (action.type === 'print') {
    appendOutput(action.text || '');
    return 'ok';
  }

  if (action.type === 'wait') {
    await new Promise(r => setTimeout(r, action.durationMs || 0));
    if (_stateTokens.get(stateId) !== token) return 'cancelled';
    return 'ok';
  }

  if (action.type === 'message') {
    const trigger = action.text || '';
    const ok = fsm.fire(trigger);
    if (!ok) appendOutput(`[エラー] "${trigger}" — 遷移先が見つかりません`, true);
    return 'transitioned';
  }

  return 'ok';
}

// ===== Output log =====

const MAX_LOG_LINES = 30;
let _logLines = [];

function appendOutput(text, isErr = false) {
  const log = document.getElementById('output-log');
  const line = document.createElement('div');
  line.className = 'log-line' + (isErr ? ' err' : '');
  line.textContent = text;
  log.appendChild(line);

  _logLines.push(line);
  if (_logLines.length > MAX_LOG_LINES) {
    _logLines.shift().remove();
  }

  log.style.display = 'block';
  log.scrollTop = log.scrollHeight;
}

// ===== Action script parser =====

function parseActionScript(script) {
  const lines = script.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  return lines.map(line => {
    const colon = line.indexOf(':');
    if (colon === -1) throw new Error(`書式エラー: ${line}`);
    const type  = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (type === 'print')   return { type: 'print', text: value };
    if (type === 'wait')    return { type: 'wait', durationMs: parseWaitMs(value) };
    if (type === 'message') return { type: 'message', text: value };
    throw new Error(`未対応のアクション: ${type}`);
  });
}

function parseWaitMs(value) {
  const v = value.toLowerCase();
  if (v.endsWith('ms')) return Math.max(0, Math.round(Number(v.slice(0, -2))));
  if (v.endsWith('s'))  return Math.max(0, Math.round(Number(v.slice(0, -1)) * 1000));
  return Math.max(0, Math.round(Number(v)));
}

function actionsToScript(actions = []) {
  return actions.map(a => {
    if (a.type === 'print')   return `print: ${a.text || ''}`;
    if (a.type === 'wait')    return `wait: ${a.durationMs}ms`;
    if (a.type === 'message') return `message: ${a.text || ''}`;
    return '';
  }).filter(Boolean).join('\n');
}

// ===== Action editor modal =====

let _modalResolve = null;

function showActionEditor(stateId) {
  const s = fsm.states.get(stateId);
  if (!s) return;

  const modal = document.getElementById('action-modal');
  const ta    = document.getElementById('action-modal-ta');
  ta.value = actionsToScript(s.actions || []);
  modal.classList.add('show');
  ta.focus();

  _modalResolve = (script) => {
    modal.classList.remove('show');
    if (script === null) return;
    try {
      const actions = parseActionScript(script);
      fsm.setStateActions(stateId, actions);
      refreshPanel();
      showToast('アクションを更新しました');
    } catch (e) {
      showToast(e.message, 2800);
    }
  };

  document.getElementById('amod-ok').onclick = () => _modalResolve(ta.value);
  document.getElementById('amod-cancel').onclick = () => _modalResolve(null);

  // close on backdrop click
  modal.onclick = (e) => { if (e.target === modal) _modalResolve(null); };

  // Ctrl+Enter to confirm
  ta.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); _modalResolve(ta.value); }
    if (e.key === 'Escape') _modalResolve(null);
  };
}
