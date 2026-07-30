// Card canvas - pan/zoom/drag/resize logic ported from the Digital DM Screen's
// WindowCanvas, with each "window" being an index card plus a node-connection layer.
import React, { useEffect, useRef, useState } from 'react';
import {
  useBoardStore,
  CARD_COLORS,
  CARD_COLOR_ORDER,
  DEFAULT_CARD_SIZE,
  type ScriptCard,
} from '../store/useBoardStore';
import { edgePath, edgeMidpoint, dragPath, type Rect, type Side } from '../utils/edgeGeometry';
import { downloadBoard, parseBoardFile } from '../utils/boardIO';
import RichTextEditor from './RichTextEditor';

const GRID_SIZE = 20;
const MIN_WIDTH = 240;
const MIN_HEIGHT = 160;
const INITIAL_ZOOM = 0.8;
const KEY_ZOOM_STEP = 0.1;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 10;

const VIEW_KEY = 'script-helper.view';

const snapToGrid = (value: number) => Math.round(value / GRID_SIZE) * GRID_SIZE;

type ViewState = { pan: { x: number; y: number }; zoom: number };

function loadView(): ViewState | null {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    return raw ? (JSON.parse(raw) as ViewState) : null;
  } catch {
    return null;
  }
}

function CardCanvas() {
  const cards = useBoardStore(s => s.cards);
  const edges = useBoardStore(s => s.edges);
  const addCard = useBoardStore(s => s.addCard);
  const updateCard = useBoardStore(s => s.updateCard);
  const removeCard = useBoardStore(s => s.removeCard);
  const addEdge = useBoardStore(s => s.addEdge);
  const removeEdge = useBoardStore(s => s.removeEdge);
  const clearBoard = useBoardStore(s => s.clearBoard);
  const hydrate = useBoardStore(s => s.hydrate);

  const [isPanning, setIsPanning] = useState(false);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [zIndices, setZIndices] = useState<Record<string, number>>({});
  const [topZ, setTopZ] = useState(1);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');

  const [ioError, setIoError] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardDivRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const edgePathRefs = useRef<Map<string, SVGPathElement>>(new Map());
  const tempPathRef = useRef<SVGPathElement | null>(null);

  // pan/zoom refs bypass React state for performance (same trick as the DM screen)
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(INITIAL_ZOOM);
  const panStart = useRef({ x: 0, y: 0 });
  const rafPanPending = useRef(false);
  const pendingPan = useRef({ x: 0, y: 0 });
  const clearWillChangeTimer = useRef<number | null>(null);
  const saveViewTimer = useRef<number | null>(null);

  // Touch pan/pinch state
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const pinchStartDistance = useRef<number | null>(null);
  const pinchStartZoom = useRef<number>(1);
  const pinchStartPan = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pinchStartMid = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const singleTouchPanning = useRef(false);
  const singleTouchStart = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const anyCards = Object.keys(cards).length > 0;

  /** Current card rect in canvas coordinates - reads the DOM during gestures so
   *  connection lines track live drags, falling back to the store. */
  const getCardRect = (id: string): Rect | null => {
    const el = cardDivRefs.current[id];
    if (el) {
      return {
        x: parseFloat(el.style.left) || 0,
        y: parseFloat(el.style.top) || 0,
        width: el.offsetWidth,
        height: el.offsetHeight,
      };
    }
    const card = useBoardStore.getState().cards[id];
    return card ? { x: card.x, y: card.y, width: card.width, height: card.height } : null;
  };

  /** Redraw the SVG paths of every edge touching a card - called during drags/resizes */
  const redrawEdgesFor = (cardId: string) => {
    const { edges: currentEdges } = useBoardStore.getState();
    for (const edge of Object.values(currentEdges)) {
      if (edge.from !== cardId && edge.to !== cardId) continue;
      const from = getCardRect(edge.from);
      const to = getCardRect(edge.to);
      if (!from || !to) continue;
      const d = edgePath(from, to);
      edgePathRefs.current.get(edge.id)?.setAttribute('d', d);
      edgePathRefs.current.get(`${edge.id}:hit`)?.setAttribute('d', d);
    }
  };

  /** Apply pan/zoom directly to the DOM */
  const applyTransform = React.useCallback(() => {
    const el = canvasContainerRef.current;
    const wrapper = wrapperRef.current;
    if (!el) return;
    const { x, y } = panRef.current;
    const z = zoomRef.current;
    el.style.transform = `translate(${x}px, ${y}px) scale(${z})`;

    // Dot grid lives on the fixed wrapper - shift it so it pans/zooms with the canvas
    if (wrapper) {
      wrapper.style.backgroundPosition = `${x}px ${y}px`;
      wrapper.style.backgroundSize = `${GRID_SIZE * 2 * z}px ${GRID_SIZE * 2 * z}px`;
    }

    // Promote to GPU layer while moving, then clear so the browser re-rasterizes crisply
    el.style.willChange = 'transform';
    if (clearWillChangeTimer.current) clearTimeout(clearWillChangeTimer.current);
    clearWillChangeTimer.current = window.setTimeout(() => {
      el.style.willChange = 'auto';
      clearWillChangeTimer.current = null;
    }, 150);

    if (saveViewTimer.current) clearTimeout(saveViewTimer.current);
    saveViewTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(
          VIEW_KEY,
          JSON.stringify({ pan: { ...panRef.current }, zoom: zoomRef.current })
        );
      } catch {}
    }, 500);
  }, []);

  // Cards auto-grow with their content, so watch for size changes and keep the
  // connection lines glued to the card edges while typing
  useEffect(() => {
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.cardId;
        if (id) redrawEdgesFor(id);
      }
    });
    for (const el of Object.values(cardDivRefs.current)) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, edges]);

  // Restore last view on mount
  useEffect(() => {
    const view = loadView();
    if (view) {
      panRef.current = view.pan;
      zoomRef.current = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom));
    }
    applyTransform();
  }, [applyTransform]);

  /** Zoom helpers */
  const applyZoomAt = React.useCallback(
    (anchorX: number, anchorY: number, targetZoom: number) => {
      const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, targetZoom));
      const ratio = newZoom / zoomRef.current;
      zoomRef.current = newZoom;
      panRef.current = {
        x: anchorX - (anchorX - panRef.current.x) * ratio,
        y: anchorY - (anchorY - panRef.current.y) * ratio,
      };
      applyTransform();
    },
    [applyTransform]
  );

  // Wheel: ctrl+wheel = zoom, two-finger trackpad = pan (skips scrollable content)
  useEffect(() => {
    const isInsideScrollableElement = (el: HTMLElement | null): boolean => {
      let current = el;
      while (current && current !== wrapperRef.current) {
        const style = window.getComputedStyle(current);
        const overflowY = style.overflowY;
        const overflowX = style.overflowX;
        const hasVerticalScroll =
          (overflowY === 'auto' || overflowY === 'scroll') &&
          current.scrollHeight > current.clientHeight;
        const hasHorizontalScroll =
          (overflowX === 'auto' || overflowX === 'scroll') &&
          current.scrollWidth > current.clientWidth;
        if (hasVerticalScroll || hasHorizontalScroll) return true;
        current = current.parentElement;
      }
      return false;
    };

    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement;

      if (e.ctrlKey) {
        e.preventDefault();
        const currentZoom = zoomRef.current;
        const delta = -e.deltaY * 0.001;
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, currentZoom + delta));
        if (!wrapperRef.current) return;
        const rect = wrapperRef.current.getBoundingClientRect();
        applyZoomAt(e.clientX - rect.left, e.clientY - rect.top, nextZoom);
      } else {
        if (isInsideScrollableElement(target)) return;
        // Mouse scroll wheels emit large deltaY-only steps; let those zoom-free pans
        // come only from trackpads (small continuous deltas, often both axes).
        const isMouseWheel = e.deltaX === 0 && Math.abs(e.deltaY) > 50;
        if (isMouseWheel) return;
        e.preventDefault();
        panRef.current = {
          x: panRef.current.x - e.deltaX,
          y: panRef.current.y - e.deltaY,
        };
        applyTransform();
      }
    };
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleWheel);
  }, [applyTransform, applyZoomAt]);

  // Touch: one-finger pan + two-finger pinch zoom
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const getDistance = (t1: Touch, t2: Touch) => {
      const dx = t1.clientX - t2.clientX;
      const dy = t1.clientY - t2.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    };

    const isInteractiveElement = (el: HTMLElement | null): boolean => {
      if (!el) return false;
      return !!el.closest(
        'button, input, textarea, select, a, [contenteditable="true"], [data-no-drag="true"], .card-title-bar, [data-resize-handle="true"], [data-card-content]'
      );
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const target = e.target as HTMLElement;
        if (!isInteractiveElement(target)) {
          singleTouchPanning.current = true;
          singleTouchStart.current = {
            x: e.touches[0].clientX - panRef.current.x,
            y: e.touches[0].clientY - panRef.current.y,
          };
        }
      } else if (e.touches.length === 2) {
        singleTouchPanning.current = false;
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        pinchStartDistance.current = getDistance(e.touches[0], e.touches[1]);
        pinchStartZoom.current = zoomRef.current;
        pinchStartPan.current = { ...panRef.current };
        pinchStartMid.current = { x: midX, y: midY };
        touchStart.current = { x: midX, y: midY };
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1 && singleTouchPanning.current) {
        e.preventDefault();
        panRef.current = {
          x: e.touches[0].clientX - singleTouchStart.current.x,
          y: e.touches[0].clientY - singleTouchStart.current.y,
        };
        applyTransform();
      } else if (e.touches.length === 2 && touchStart.current && pinchStartDistance.current) {
        e.preventDefault();
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const scale = getDistance(e.touches[0], e.touches[1]) / pinchStartDistance.current;
        const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinchStartZoom.current * scale));
        const rect = wrapperRef.current?.getBoundingClientRect();
        if (!rect) return;
        const anchorX = pinchStartMid.current.x - rect.left;
        const anchorY = pinchStartMid.current.y - rect.top;
        const zoomRatio = newZoom / pinchStartZoom.current;
        zoomRef.current = newZoom;
        panRef.current = {
          x: anchorX - (anchorX - pinchStartPan.current.x) * zoomRatio + (midX - pinchStartMid.current.x),
          y: anchorY - (anchorY - pinchStartPan.current.y) * zoomRatio + (midY - pinchStartMid.current.y),
        };
        applyTransform();
      }
    };

    const handleTouchEnd = () => {
      singleTouchPanning.current = false;
      touchStart.current = null;
      pinchStartDistance.current = null;
    };

    wrapper.addEventListener('touchstart', handleTouchStart, { passive: false });
    wrapper.addEventListener('touchmove', handleTouchMove, { passive: false });
    wrapper.addEventListener('touchend', handleTouchEnd);
    wrapper.addEventListener('touchcancel', handleTouchEnd);
    return () => {
      wrapper.removeEventListener('touchstart', handleTouchStart);
      wrapper.removeEventListener('touchmove', handleTouchMove);
      wrapper.removeEventListener('touchend', handleTouchEnd);
      wrapper.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [applyTransform]);

  // Keyboard: ctrl +/-/0 zoom, delete removes the selected connection
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        !!t &&
        (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable === true);

      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selectedEdgeId) {
        e.preventDefault();
        removeEdge(selectedEdgeId);
        setSelectedEdgeId(null);
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod || typing) return;
      const isPlus = e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd';
      const isMinus =
        e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract';
      const isReset = e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0';
      if (!isPlus && !isMinus && !isReset) return;

      e.preventDefault();
      const rect = wrapperRef.current?.getBoundingClientRect();
      const anchorX = rect ? rect.width / 2 : window.innerWidth / 2;
      const anchorY = rect ? rect.height / 2 : window.innerHeight / 2;
      if (isReset) {
        applyZoomAt(anchorX, anchorY, INITIAL_ZOOM);
        return;
      }
      applyZoomAt(anchorX, anchorY, zoomRef.current + (isPlus ? KEY_ZOOM_STEP : -KEY_ZOOM_STEP));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyZoomAt, removeEdge, selectedEdgeId]);

  /** Panning (middle mouse or alt+drag) */
  const handlePanningStart = (e: React.MouseEvent) => {
    // Edge UI (hit paths, delete button) stops mousedown propagation, so any
    // mousedown that reaches the wrapper means "clicked elsewhere" - deselect.
    setSelectedEdgeId(null);
    const t = e.target as HTMLElement | null;
    if (
      t &&
      t.closest(
        'button, input, textarea, select, a, [contenteditable="true"], [data-no-drag="true"], [data-drag-handle]'
      )
    ) {
      return;
    }
    if (e.button === 1 || e.altKey) {
      e.preventDefault();
      setIsPanning(true);
      panStart.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
    }
  };

  const handlePanningMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    pendingPan.current = { x: e.clientX - panStart.current.x, y: e.clientY - panStart.current.y };
    if (!rafPanPending.current) {
      rafPanPending.current = true;
      requestAnimationFrame(() => {
        panRef.current = pendingPan.current;
        applyTransform();
        rafPanPending.current = false;
      });
    }
  };

  const handlePanningEnd = () => setIsPanning(false);

  /** Z-order: bring to front */
  const bringToFront = (id: string) => {
    if (zIndices[id] === topZ) return;
    setZIndices(prev => ({ ...prev, [id]: topZ + 1 }));
    setTopZ(z => z + 1);
  };

  /** Card drag via title bar - direct DOM while moving, one store commit at the end */
  const handleDragStart = (e: React.MouseEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    bringToFront(id);
    setSelectedEdgeId(null);

    const card = useBoardStore.getState().cards[id];
    if (!card) return;
    const canvasX = (e.clientX - panRef.current.x) / zoomRef.current;
    const canvasY = (e.clientY - panRef.current.y) / zoomRef.current;
    const offsetX = canvasX - card.x;
    const offsetY = canvasY - card.y;

    let lastX = card.x;
    let lastY = card.y;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const newX = snapToGrid((moveEvent.clientX - panRef.current.x) / zoomRef.current - offsetX);
      const newY = snapToGrid((moveEvent.clientY - panRef.current.y) / zoomRef.current - offsetY);
      lastX = newX;
      lastY = newY;
      const el = cardDivRefs.current[id];
      if (el) {
        el.style.left = `${newX}px`;
        el.style.top = `${newY}px`;
      }
      redrawEdgesFor(id);
    };
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      updateCard(id, { x: lastX, y: lastY });
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  /** Card resize from edge/corner handles */
  const handleResize = (e: React.MouseEvent, id: string, direction: string) => {
    e.stopPropagation();
    e.preventDefault();
    bringToFront(id);
    setSelectedEdgeId(null);

    const target = cardDivRefs.current[id];
    const card = useBoardStore.getState().cards[id];
    if (!target || !card) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = target.offsetWidth;
    const startHeight = target.offsetHeight;
    const startLeft = card.x;
    const startTop = card.y;

    let lastWidth = startWidth;
    let lastHeight = startHeight;
    let lastLeft = startLeft;
    let lastTop = startTop;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const dx = (moveEvent.clientX - startX) / zoomRef.current;
      const dy = (moveEvent.clientY - startY) / zoomRef.current;
      let newWidth = startWidth;
      let newHeight = startHeight;
      let newLeft = startLeft;
      let newTop = startTop;

      if (direction.includes('e')) newWidth = snapToGrid(startWidth + dx);
      if (direction.includes('s')) newHeight = snapToGrid(startHeight + dy);
      if (direction.includes('w')) {
        newWidth = snapToGrid(startWidth - dx);
        newLeft = snapToGrid(startLeft + dx);
      }
      if (direction.includes('n')) {
        newHeight = snapToGrid(startHeight - dy);
        newTop = snapToGrid(startTop + dy);
      }

      const clampedW = Math.max(MIN_WIDTH, newWidth);
      const clampedH = Math.max(MIN_HEIGHT, newHeight);

      // Height acts as a minimum - content can always push the card taller
      target.style.width = `${clampedW}px`;
      target.style.minHeight = `${clampedH}px`;
      target.style.left = `${newLeft}px`;
      target.style.top = `${newTop}px`;

      lastLeft = newLeft;
      lastTop = newTop;
      lastWidth = clampedW;
      lastHeight = clampedH;
      redrawEdgesFor(id);
    };
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      updateCard(id, { x: lastLeft, y: lastTop, width: lastWidth, height: lastHeight });
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  const renderResizeHandles = (id: string) => {
    const edgeStyleMap: Record<string, string> = {
      n: 'top-0 left-0 w-full h-2 cursor-ns-resize',
      s: 'bottom-0 left-0 w-full h-2 cursor-ns-resize',
      e: 'top-0 right-0 w-2 h-full cursor-ew-resize',
      w: 'top-0 left-0 w-2 h-full cursor-ew-resize',
    };
    const cornerStyleMap: Record<string, string> = {
      nw: 'top-0 left-0 w-3 h-3 cursor-nwse-resize',
      ne: 'top-0 right-0 w-3 h-3 cursor-nesw-resize',
      se: 'bottom-0 right-0 w-3 h-3 cursor-nwse-resize',
      sw: 'bottom-0 left-0 w-3 h-3 cursor-nesw-resize',
    };
    return [
      ...(['n', 'e', 's', 'w'] as const).map(dir => (
        <div
          key={dir}
          data-resize-handle="true"
          className={`absolute z-20 ${edgeStyleMap[dir]}`}
          onMouseDown={e => handleResize(e, id, dir)}
        />
      )),
      ...(['nw', 'ne', 'se', 'sw'] as const).map(dir => (
        <div
          key={dir}
          data-resize-handle="true"
          className={`absolute z-30 ${cornerStyleMap[dir]}`}
          onMouseDown={e => handleResize(e, id, dir)}
        />
      )),
    ];
  };

  /** Connection drag from a port dot to another card */
  const startConnection = (e: React.MouseEvent, cardId: string, side: Side) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    bringToFront(cardId);
    setSelectedEdgeId(null);
    setConnecting(cardId);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const pt = {
        x: (moveEvent.clientX - panRef.current.x) / zoomRef.current,
        y: (moveEvent.clientY - panRef.current.y) / zoomRef.current,
      };
      const rect = getCardRect(cardId);
      if (rect && tempPathRef.current) {
        tempPathRef.current.setAttribute('d', dragPath(rect, side, pt));
      }
    };
    const onMouseUp = (upEvent: MouseEvent) => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      const el = document.elementFromPoint(upEvent.clientX, upEvent.clientY) as HTMLElement | null;
      const targetId = el?.closest('[data-card-id]')?.getAttribute('data-card-id') ?? null;
      if (targetId && targetId !== cardId) addEdge(cardId, targetId);
      setConnecting(null);
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  /** Canvas context menu */
  const handleContextMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      return;
    e.preventDefault();
    setMenuPos({ x: e.clientX, y: e.clientY });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const menu = document.getElementById('canvas-context-menu');
      if (menu && !menu.contains(e.target as Node)) setMenuPos(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toCanvasPoint = (clientX: number, clientY: number) => ({
    x: (clientX - panRef.current.x) / zoomRef.current,
    y: (clientY - panRef.current.y) / zoomRef.current,
  });

  const createCardAt = (clientX: number, clientY: number) => {
    const pt = toCanvasPoint(clientX, clientY);
    const id = addCard(snapToGrid(pt.x), snapToGrid(pt.y));
    bringToFront(id);
    return id;
  };

  const createCardAtCenter = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const pt = toCanvasPoint(cx, cy);
    const id = addCard(
      snapToGrid(pt.x - DEFAULT_CARD_SIZE.width / 2),
      snapToGrid(pt.y - DEFAULT_CARD_SIZE.height / 2)
    );
    bringToFront(id);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (e.target !== wrapperRef.current && e.target !== canvasContainerRef.current) return;
    createCardAt(e.clientX, e.clientY);
  };

  const resetView = () => {
    panRef.current = { x: 0, y: 0 };
    zoomRef.current = INITIAL_ZOOM;
    applyTransform();
    setMenuPos(null);
  };

  /** Export / import the whole board (cards, positions, sizes, colors, connections) */
  const handleExport = () => {
    downloadBoard();
    setMenuPos(null);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
    setMenuPos(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // let the same file be picked again later
    if (!file) return;
    try {
      const { cards: nextCards, edges: nextEdges } = parseBoardFile(await file.text());
      const hasExisting = Object.keys(useBoardStore.getState().cards).length > 0;
      if (
        hasExisting &&
        !window.confirm('Importing replaces your current board. Continue?')
      ) {
        return;
      }
      hydrate(nextCards, nextEdges);
      setSelectedEdgeId(null);
      setZIndices({});
      setTopZ(1);
      setIoError(null);
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'Could not import that file.');
    }
  };

  // Auto-dismiss the import error after a few seconds
  useEffect(() => {
    if (!ioError) return;
    const t = window.setTimeout(() => setIoError(null), 5000);
    return () => window.clearTimeout(t);
  }, [ioError]);

  /** Title editing */
  const startTitleEdit = (card: ScriptCard) => {
    setEditingTitleId(card.id);
    setTitleDraft(card.title);
  };
  const commitTitleEdit = () => {
    if (editingTitleId) updateCard(editingTitleId, { title: titleDraft.trim() || 'Untitled' });
    setEditingTitleId(null);
  };

  const cycleColor = (card: ScriptCard) => {
    const idx = CARD_COLOR_ORDER.indexOf(card.color);
    updateCard(card.id, { color: CARD_COLOR_ORDER[(idx + 1) % CARD_COLOR_ORDER.length] });
  };

  const selectedEdge = selectedEdgeId ? edges[selectedEdgeId] : null;
  const selectedEdgeMid = (() => {
    if (!selectedEdge) return null;
    const from = getCardRect(selectedEdge.from);
    const to = getCardRect(selectedEdge.to);
    return from && to ? edgeMidpoint(from, to) : null;
  })();

  const portStyle: Record<Side, string> = {
    n: 'left-1/2 -top-1.5 -translate-x-1/2',
    s: 'left-1/2 -bottom-1.5 -translate-x-1/2',
    w: 'top-1/2 -left-1.5 -translate-y-1/2',
    e: 'top-1/2 -right-1.5 -translate-y-1/2',
  };

  return (
    <div
      ref={wrapperRef}
      className="fixed inset-0 select-none overflow-hidden bg-[var(--bg-deep)] text-[var(--text-primary)]"
      style={{
        cursor: isPanning ? 'grabbing' : undefined,
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)',
        backgroundSize: `${GRID_SIZE * 2 * INITIAL_ZOOM}px ${GRID_SIZE * 2 * INITIAL_ZOOM}px`,
      }}
      onMouseDown={handlePanningStart}
      onMouseMove={handlePanningMove}
      onMouseUp={handlePanningEnd}
      onMouseLeave={handlePanningEnd}
      onContextMenu={handleContextMenu}
      onDoubleClick={handleDoubleClick}
    >
      {/* Toolbar */}
      <div className="fixed left-4 top-4 z-50 flex items-center gap-2 text-xs">
        <span className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 font-bold tracking-widest">
          SCRIPT HELPER
        </span>
        <button
          onClick={createCardAtCenter}
          className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 hover:bg-[var(--bg-hover)]"
          title="Add a new card at the center of the view"
        >
          + card
        </button>
        <button
          onClick={resetView}
          className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 hover:bg-[var(--bg-hover)]"
          title="Reset pan and zoom"
        >
          reset view
        </button>

        <span className="mx-0.5 h-5 w-px bg-[var(--border)]" />

        <button
          onClick={handleExport}
          disabled={!anyCards}
          className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-40"
          title="Download the whole board (cards, positions, connections) as a .json file"
        >
          export
        </button>
        <button
          onClick={handleImportClick}
          className="rounded-sm border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5 hover:bg-[var(--bg-hover)]"
          title="Load a board from a .json file (replaces the current board)"
        >
          import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleImportFile}
        />
      </div>

      {/* Import error toast */}
      {ioError && (
        <div className="fixed left-4 top-16 z-50 max-w-[320px] rounded-sm border border-[var(--accent)] bg-[var(--bg-deep)] px-3 py-2 text-xs text-[var(--accent)]">
          {ioError}
        </div>
      )}

      {/* Hint */}
      <div className="pointer-events-none fixed bottom-3 right-4 z-50 text-[10px] text-[var(--text-muted)]">
        double-click: new card · drag edge dots: connect · alt+drag / middle-click: pan ·
        ctrl+scroll: zoom
      </div>

      {/* Empty state */}
      {!anyCards && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center">
          <div className="text-center text-[var(--text-muted)]">
            <div className="mb-2 text-lg font-bold tracking-widest text-[var(--text-primary)] opacity-70">
              [ SCRIPT HELPER ]
            </div>
            <div className="text-xs leading-relaxed">
              double-click anywhere to lay down your first index card
              <br />
              hover a card and drag its edge dots onto another card to string them together
            </div>
          </div>
        </div>
      )}

      <div
        ref={canvasContainerRef}
        className="absolute"
        style={{
          transform: `translate(0px, 0px) scale(${INITIAL_ZOOM})`,
          transformOrigin: '0 0',
          width: '100000px',
          height: '100000px',
        }}
      >
        {/* Connection layer - sits beneath the cards */}
        <svg
          className="absolute left-0 top-0"
          width="1"
          height="1"
          style={{ overflow: 'visible', pointerEvents: 'none' }}
        >
          {Object.values(edges).map(edge => {
            if (!cards[edge.from] || !cards[edge.to]) return null;
            // Measure the DOM so edges track cards that grew taller than their
            // stored height (content pushes the card down as you type)
            const from = getCardRect(edge.from);
            const to = getCardRect(edge.to);
            if (!from || !to) return null;
            const d = edgePath(from, to);
            const isSelected = edge.id === selectedEdgeId;
            return (
              <g key={edge.id}>
                <path
                  ref={el => {
                    if (el) edgePathRefs.current.set(edge.id, el);
                    else edgePathRefs.current.delete(edge.id);
                  }}
                  d={d}
                  fill="none"
                  stroke={isSelected ? 'var(--accent)' : 'var(--text-muted)'}
                  strokeWidth={isSelected ? 3 : 2}
                  style={{ pointerEvents: 'none' }}
                />
                <path
                  ref={el => {
                    if (el) edgePathRefs.current.set(`${edge.id}:hit`, el);
                    else edgePathRefs.current.delete(`${edge.id}:hit`);
                  }}
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    setSelectedEdgeId(prev => (prev === edge.id ? null : edge.id));
                  }}
                />
              </g>
            );
          })}
          {connecting && (
            <path
              ref={tempPathRef}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="6 4"
              style={{ pointerEvents: 'none' }}
            />
          )}
        </svg>

        {/* Selected connection delete button */}
        {selectedEdge && selectedEdgeMid && (
          <button
            className="absolute z-[500] flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--accent)] bg-[var(--bg-deep)] text-xs text-[var(--accent)] hover:bg-[var(--bg-hover)]"
            style={{ left: selectedEdgeMid.x, top: selectedEdgeMid.y }}
            title="Remove connection"
            onMouseDown={e => e.stopPropagation()}
            onClick={() => {
              removeEdge(selectedEdge.id);
              setSelectedEdgeId(null);
            }}
          >
            ✕
          </button>
        )}

        {/* Cards */}
        {Object.values(cards).map(card => {
          const colors = CARD_COLORS[card.color];
          return (
            <div
              key={card.id}
              data-card-id={card.id}
              ref={el => {
                cardDivRefs.current[card.id] = el;
              }}
              className="group absolute flex flex-col rounded-sm shadow-lg"
              style={{
                left: card.x,
                top: card.y,
                width: `${card.width}px`,
                minHeight: `${card.height}px`,
                zIndex: zIndices[card.id] || 1,
                backgroundColor: colors.bg,
                border: `1px solid ${colors.border}`,
              }}
              onMouseDown={() => bringToFront(card.id)}
            >
              {/* Title bar */}
              <div
                className="card-title-bar relative flex shrink-0 cursor-move items-center justify-between gap-2 px-3 py-1.5 text-xs font-bold"
                style={{ backgroundColor: colors.header }}
                onMouseDown={e => {
                  if (editingTitleId === card.id) return;
                  handleDragStart(e, card.id);
                }}
                onDoubleClick={e => {
                  e.stopPropagation();
                  startTitleEdit(card);
                }}
              >
                {editingTitleId === card.id ? (
                  <input
                    autoFocus
                    value={titleDraft}
                    onChange={e => setTitleDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') commitTitleEdit();
                      if (e.key === 'Escape') setEditingTitleId(null);
                    }}
                    onBlur={commitTitleEdit}
                    onMouseDown={e => e.stopPropagation()}
                    className="w-full border-b border-[var(--text-muted)] bg-transparent text-xs font-bold outline-none"
                  />
                ) : (
                  <span className="truncate uppercase tracking-wider" title="Double-click to rename">
                    {card.title}
                  </span>
                )}

                <div className="flex items-center gap-1">
                  <button
                    onClick={e => {
                      e.stopPropagation();
                      cycleColor(card);
                    }}
                    onMouseDown={e => e.stopPropagation()}
                    className="flex h-5 w-5 items-center justify-center rounded-sm hover:bg-[var(--bg-hover)]"
                    aria-label="Cycle card color"
                    title="Cycle card color"
                  >
                    <span
                      className="block h-3 w-3 rounded-full border"
                      style={{
                        backgroundColor:
                          CARD_COLORS[
                            CARD_COLOR_ORDER[
                              (CARD_COLOR_ORDER.indexOf(card.color) + 1) % CARD_COLOR_ORDER.length
                            ]
                          ].header,
                        borderColor: 'var(--text-muted)',
                      }}
                    />
                  </button>
                  <button
                    onClick={e => {
                      e.stopPropagation();
                      removeCard(card.id);
                    }}
                    onMouseDown={e => e.stopPropagation()}
                    className="flex h-5 w-5 items-center justify-center rounded-sm text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    aria-label="Delete card"
                    title="Delete card"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* The red rule line of a paper index card */}
              <div
                className="h-[2px] shrink-0"
                style={{ backgroundColor: 'var(--accent)', opacity: 0.55 }}
              />

              {/* Body */}
              <div data-card-content="true" className="flex flex-1 flex-col">
                <RichTextEditor
                  value={card.content}
                  onUpdate={html => updateCard(card.id, { content: html })}
                  placeholder="Type your scene, beat, or note… (right-click for formatting)"
                />
              </div>

              {/* Connection ports */}
              {(['n', 'e', 's', 'w'] as const).map(side => (
                <div
                  key={side}
                  data-no-drag="true"
                  className={`absolute z-40 h-3 w-3 cursor-crosshair rounded-full border border-[var(--bg-deep)] bg-[var(--accent)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 hover:scale-125 ${portStyle[side]}`}
                  title="Drag to another card to connect"
                  onMouseDown={e => startConnection(e, card.id, side)}
                />
              ))}

              {renderResizeHandles(card.id)}
            </div>
          );
        })}
      </div>

      {/* Canvas context menu */}
      {menuPos && (
        <div
          id="canvas-context-menu"
          className="fixed z-[9999] min-w-[200px] whitespace-nowrap rounded-sm border border-[var(--bg-secondary)] bg-[var(--bg-deep)] p-1 text-xs shadow-lg"
          style={{
            left: Math.min(menuPos.x, window.innerWidth - 210),
            top: Math.min(menuPos.y, window.innerHeight - 210),
          }}
          onContextMenu={e => e.preventDefault()}
        >
          <div
            className="cursor-pointer rounded px-3 py-1.5 hover:bg-[var(--bg-hover)]"
            onClick={() => {
              createCardAt(menuPos.x, menuPos.y);
              setMenuPos(null);
            }}
          >
            + new card here
          </div>
          <div
            className="cursor-pointer rounded px-3 py-1.5 hover:bg-[var(--bg-hover)]"
            onClick={resetView}
          >
            reset view
          </div>
          <div className="my-1 h-px bg-[var(--bg-secondary)]" />
          <div
            className={`rounded px-3 py-1.5 ${anyCards ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : 'cursor-default opacity-40'}`}
            onClick={() => anyCards && handleExport()}
          >
            export board…
          </div>
          <div
            className="cursor-pointer rounded px-3 py-1.5 hover:bg-[var(--bg-hover)]"
            onClick={handleImportClick}
          >
            import board…
          </div>
          <div className="my-1 h-px bg-[var(--bg-secondary)]" />
          <div
            className="cursor-pointer rounded px-3 py-1.5 text-[var(--accent)] hover:bg-[var(--bg-hover)]"
            onClick={() => {
              if (window.confirm('Clear the whole board? This removes every card and connection.')) {
                clearBoard();
              }
              setMenuPos(null);
            }}
          >
            clear board…
          </div>
        </div>
      )}
    </div>
  );
}

export default CardCanvas;
