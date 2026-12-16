import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GitBranch, Minus, Plus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const API_BASE_URL = 'http://localhost:8000/api';

const NODE_W = 168;
const NODE_H = 62;
const COL_GAP = 225;
const ROW_GAP = 98;

const STATUS_STYLES = {
  blocked: {
    label: 'Blocked',
    dot: 'bg-red-600',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    node: 'bg-rose-50/90 border-rose-300 text-rose-950',
  },
  in_progress: {
    label: 'In progress',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    node: 'bg-amber-50/90 border-amber-300 text-amber-950',
  },
  ready: {
    label: 'Ready',
    dot: 'bg-emerald-600',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    node: 'bg-emerald-50/90 border-emerald-400 text-emerald-950',
  },
  done: {
    label: 'Done',
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    node: 'bg-slate-100 border-slate-300 text-slate-700',
  },
};

function computeLayout(nodes, edges) {
  if (!nodes.length) return { positioned: [], width: 640, height: 340 };

  const incoming = {};
  const outgoing = {};
  nodes.forEach((n) => {
    incoming[n.id] = [];
    outgoing[n.id] = [];
  });

  edges.forEach((e) => {
    if (incoming[e.to] && outgoing[e.from]) {
      incoming[e.to].push(e.from);
      outgoing[e.from].push(e.to);
    }
  });

  const level = {};
  const calcLevel = (id, visiting = new Set()) => {
    if (level[id] !== undefined) return level[id];
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = incoming[id] || [];
    const lv = parents.length
      ? Math.max(...parents.map((pid) => calcLevel(pid, visiting) + 1))
      : 0;
    visiting.delete(id);
    level[id] = lv;
    return lv;
  };

  nodes.forEach((n) => calcLevel(n.id));

  const columns = {};
  nodes.forEach((n) => {
    const lv = level[n.id] || 0;
    if (!columns[lv]) columns[lv] = [];
    columns[lv].push(n);
  });

  const colKeys = Object.keys(columns)
    .map(Number)
    .sort((a, b) => a - b);

  let maxRows = 1;
  const positioned = [];

  colKeys.forEach((colIdx) => {
    const colNodes = columns[colIdx];
    maxRows = Math.max(maxRows, colNodes.length);
    colNodes.forEach((node, rowIdx) => {
      positioned.push({
        ...node,
        x: 36 + colIdx * COL_GAP,
        y: 36 + rowIdx * ROW_GAP,
      });
    });
  });

  const width = Math.max(640, 72 + colKeys.length * COL_GAP);
  const height = Math.max(330, 72 + maxRows * ROW_GAP);

  return { positioned, width, height };
}

export default function DependenciesView({ viewSwitcher }) {
  const { token } = useAuth();

  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [selectedId, setSelectedId] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [linkMode, setLinkMode] = useState(false);
  const [blockerId, setBlockerId] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchGraph = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/dependencies/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setGraph(data);
        setSelectedId((prev) => {
          if (prev && data.nodes.some((n) => n.id === prev)) return prev;
          const firstReady = data.nodes.find((n) => n.graph_status === 'ready');
          return firstReady ? firstReady.id : data.nodes[0]?.id ?? null;
        });
      }
    } catch (err) {
      console.error('Erro ao carregar grafo de dependências:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchGraph();
  }, [fetchGraph]);

  const { positioned, width, height } = useMemo(
    () => computeLayout(graph.nodes, graph.edges),
    [graph.nodes, graph.edges]
  );

  const nodeMap = useMemo(() => {
    const map = {};
    positioned.forEach((n) => {
      map[n.id] = n;
    });
    return map;
  }, [positioned]);

  const selectedNode = selectedId ? nodeMap[selectedId] : null;

  const toggleLinkMode = () => {
    setLinkMode((prev) => !prev);
    setBlockerId(null);
    setFeedback('');
  };

  const handleNodeClick = async (node) => {
    if (!linkMode) {
      setSelectedId(node.id);
      setFeedback('');
      return;
    }

    if (!blockerId) {
      setBlockerId(node.id);
      setSelectedId(node.id);
      setFeedback(`Blocking task: "${node.title}". Now click the task that depends on it.`);
      return;
    }

    if (blockerId === node.id) {
      setFeedback('Select a different task to create a dependency.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/dependencies/links/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ from_id: blockerId, to_id: node.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLinkMode(false);
        setBlockerId(null);
        setSelectedId(node.id);
        setFeedback('');
        await fetchGraph();
      } else {
        setFeedback(data.detail || 'Could not link tasks.');
        setBlockerId(null);
      }
    } catch (err) {
      console.error('Erro ao ligar tarefas:', err);
    }
  };

  const handleRemoveDependency = async (fromId, toId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/dependencies/links/`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ from_id: fromId, to_id: toId }),
      });
      if (res.ok) {
        await fetchGraph();
      }
    } catch (err) {
      console.error('Erro ao remover dependência:', err);
    }
  };

  const handleFinishTask = async () => {
    if (!selectedNode) return;
    try {
      const res = await fetch(`${API_BASE_URL}/user-stories/${selectedNode.id}/`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback('');
        await fetchGraph();
      } else {
        setFeedback(data.detail || 'Unable to mark the task as done.');
      }
    } catch (err) {
      console.error('Erro ao concluir tarefa:', err);
    }
  };

  const handleStartTask = async () => {
    if (!selectedNode) return;
    try {
      const res = await fetch(`${API_BASE_URL}/dependencies/stories/${selectedNode.id}/start/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback('');
        await fetchGraph();
      } else {
        setFeedback(data.detail || 'Unable to start task.');
      }
    } catch (err) {
      console.error('Erro ao iniciar tarefa:', err);
    }
  };

  return (
    <div className="relative space-y-6">
      {/* Cabeçalho (igual ao da Timeline, para o seletor de vista não mudar de sítio) */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 sm:min-h-[76px]">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Dependencies</h1>
          <p className="text-sm text-slate-500">
            Developer view: pick something that is not blocked.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleLinkMode}
          className={`px-4 h-9 rounded-lg border text-xs font-semibold transition-colors ${
            linkMode
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {linkMode ? 'Cancel linking' : 'Add dependency'}
        </button>
      </div>

      {/* Vista, zoom e legenda */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {viewSwitcher}
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(1)))}
              className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              title="Zoom out"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-3 h-8 text-xs font-semibold text-slate-700 border-x border-slate-200 hover:bg-slate-50"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(1)))}
              className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              title="Zoom in"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-4 flex-wrap text-xs font-medium text-slate-600">
          {Object.entries(STATUS_STYLES).map(([key, cfg]) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${cfg.dot}`} />
              {cfg.label}
            </span>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-medium text-blue-800">
          {feedback}
        </div>
      )}

      {/* Área Principal: Grafo + Painel Lateral */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* Canvas do Grafo */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between min-h-[410px]">
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              Loading dependency graph...
            </div>
          ) : positioned.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2">
              <GitBranch size={24} className="text-slate-400" />
              <p className="text-sm font-semibold text-slate-800">No user stories to display</p>
              <p className="text-xs text-slate-500">
                Create user stories first to map dependencies between tasks.
              </p>
            </div>
          ) : (
            <div className="overflow-auto flex-1">
              <div
                style={{
                  width: width * zoom,
                  height: height * zoom,
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    width,
                    height,
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                    position: 'relative',
                  }}
                >
                  {/* Setas direcionadas */}
                  <svg
                    width={width}
                    height={height}
                    className="absolute inset-0 pointer-events-none"
                  >
                    <defs>
                      <marker
                        id="dep-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M 0 0 L 8 4 L 0 8 z" fill="#1e293b" />
                      </marker>
                    </defs>

                    {graph.edges.map((edge) => {
                      const from = nodeMap[edge.from];
                      const to = nodeMap[edge.to];
                      if (!from || !to) return null;

                      const x1 = from.x + NODE_W;
                      const y1 = from.y + NODE_H / 2;
                      const x2 = to.x;
                      const y2 = to.y + NODE_H / 2;

                      const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
                      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

                      return (
                        <path
                          key={edge.id}
                          d={d}
                          fill="none"
                          stroke="#1e293b"
                          strokeWidth="1.4"
                          markerEnd="url(#dep-arrow)"
                        />
                      );
                    })}
                  </svg>

                  {/* Nós das Tarefas */}
                  {positioned.map((node) => {
                    const style = STATUS_STYLES[node.graph_status] || STATUS_STYLES.ready;
                    const isSelected = node.id === selectedId;
                    const isBlocker = node.id === blockerId;

                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => handleNodeClick(node)}
                        style={{
                          position: 'absolute',
                          left: node.x,
                          top: node.y,
                          width: NODE_W,
                          height: NODE_H,
                        }}
                        className={`rounded-xl border px-3 py-2 text-left transition-all flex flex-col justify-center ${
                          style.node
                        } ${
                          isSelected || isBlocker
                            ? 'ring-2 ring-slate-900 shadow-sm'
                            : 'hover:shadow-sm'
                        }`}
                      >
                        <span className="text-xs font-bold leading-tight line-clamp-2">
                          {node.title}
                        </span>
                        <span className="text-[10px] opacity-70 mt-0.5">{node.code}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <p className="text-xs text-slate-400 pt-3">
            Arrows read &ldquo;Task A &rarr; blocks &rarr; Task B&rdquo;. Use zoom to focus on one area.
          </p>
        </div>

        {/* Painel Direito */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            {selectedNode ? (
              <>
                <div className="space-y-2">
                  <h2 className="text-base font-bold text-slate-900">
                    Selected: {selectedNode.title}
                  </h2>
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      (STATUS_STYLES[selectedNode.graph_status] || STATUS_STYLES.ready).badge
                    }`}
                  >
                    {(STATUS_STYLES[selectedNode.graph_status] || STATUS_STYLES.ready).label}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs pt-1">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-slate-500 shrink-0">Depends on</span>
                    <div className="text-right font-semibold text-slate-800 space-y-1">
                      {selectedNode.depends_on.length === 0 ? (
                        <span>—</span>
                      ) : (
                        selectedNode.depends_on.map((dep) => (
                          <div key={dep.id} className="inline-flex items-center gap-1 ml-2">
                            <span>{dep.title}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDependency(dep.id, selectedNode.id)}
                              title="Remove dependency"
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <span className="text-slate-500 shrink-0">Blocks</span>
                    <span className="text-right font-semibold text-slate-800">
                      {selectedNode.blocks.length === 0
                        ? '—'
                        : selectedNode.blocks.map((b) => b.title).join(', ')}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={selectedNode.graph_status !== 'ready'}
                  onClick={handleStartTask}
                  className={`w-full h-10 rounded-lg text-xs font-semibold transition-colors ${
                    selectedNode.graph_status === 'ready'
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {selectedNode.graph_status === 'ready'
                    ? 'Start this task'
                    : selectedNode.graph_status === 'blocked'
                    ? 'Blocked by dependencies'
                    : selectedNode.graph_status === 'in_progress'
                    ? 'Task in progress'
                    : 'Task completed'}
                </button>
                {selectedNode.graph_status === 'in_progress' && (
                  <button
                    type="button"
                    onClick={handleFinishTask}
                    className="w-full h-10 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    Mark as done
                  </button>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500">Click a task node to inspect its dependencies.</p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <h3 className="text-sm font-bold text-slate-900">Add dependency</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Press &ldquo;Add dependency&rdquo;, then click two tasks to link them. The graph updates live.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}