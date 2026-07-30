import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

// ── Context menu ──────────────────────────────────────────────────────────────

type MenuPos = { x: number; y: number };

const FormatContextMenu: React.FC<{
  pos: MenuPos;
  editor: import('@tiptap/core').Editor;
  onClose: () => void;
}> = ({ pos, editor, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [showSub, setShowSub] = useState(false);
  const subRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const MENU_W = 185,
    MENU_H = 360;
  const left = Math.min(pos.x, window.innerWidth - MENU_W - 8);
  const top = Math.min(pos.y, window.innerHeight - MENU_H - 8);

  const row =
    'flex items-center gap-2 px-3 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer select-none rounded';
  const sep = 'my-1 h-px bg-[var(--bg-secondary)]';
  const ico = (active: boolean) =>
    `flex h-7 w-7 items-center justify-center rounded select-none cursor-pointer hover:bg-[var(--bg-hover)] text-[var(--text-primary)] ${active ? 'bg-[var(--bg-secondary)]' : ''}`;

  const run = useCallback(
    (cmd: (e: import('@tiptap/core').Editor) => void) => {
      cmd(editor);
      onClose();
    },
    [editor, onClose]
  );

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[9999] min-w-[180px] rounded-md border border-[var(--bg-secondary)] bg-[var(--bg-deep)] p-1 shadow-xl"
      style={{ left, top }}
      onContextMenu={e => e.preventDefault()}
    >
      {/* Inline format row */}
      <div className="flex items-center gap-0.5 px-2 py-1">
        <button
          type="button"
          title="Bold"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().toggleBold().run())}
          className={`${ico(editor.isActive('bold'))}      text-[13px] font-bold`}
        >
          B
        </button>
        <button
          type="button"
          title="Italic"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().toggleItalic().run())}
          className={`${ico(editor.isActive('italic'))}    text-[13px] italic`}
        >
          I
        </button>
        <button
          type="button"
          title="Strikethrough"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().toggleStrike().run())}
          className={`${ico(editor.isActive('strike'))}    text-[13px] line-through`}
        >
          S
        </button>
        <button
          type="button"
          title="Code"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().toggleCode().run())}
          className={`${ico(editor.isActive('code'))}      text-[11px]`}
        >{`<>`}</button>
        <span className="mx-1 h-5 w-px bg-[var(--bg-secondary)]" />
        <button
          type="button"
          title="Undo"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().undo().run())}
          disabled={!editor.can().undo()}
          className={`${ico(false)} text-[14px] disabled:opacity-30`}
        >
          ↩
        </button>
        <button
          type="button"
          title="Redo"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().redo().run())}
          disabled={!editor.can().redo()}
          className={`${ico(false)} text-[14px] disabled:opacity-30`}
        >
          ↪
        </button>
      </div>

      <div className={sep} />

      {/* Text size row */}
      <div className="flex items-center gap-0.5 px-2 py-1">
        <button
          type="button"
          title="Body text"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run(e => e.chain().focus().setParagraph().run())}
          className={`${ico(editor.isActive('paragraph'))} text-[12px]`}
        >
          ¶
        </button>
        {([1, 2, 3] as const).map(level => (
          <button
            key={level}
            type="button"
            title={`Heading ${level}`}
            onMouseDown={e => e.preventDefault()}
            onClick={() => run(e => e.chain().focus().toggleHeading({ level }).run())}
            className={`${ico(editor.isActive('heading', { level }))} text-[11px] font-bold`}
          >
            H{level}
          </button>
        ))}
      </div>

      <div className={sep} />

      {/* Paragraph submenu */}
      <div
        className={`${row} relative justify-between`}
        onMouseEnter={() => setShowSub(true)}
        onMouseLeave={e => {
          if (!subRef.current?.contains(e.relatedTarget as Node)) setShowSub(false);
        }}
      >
        <span>Paragraph</span>
        <span className="text-[10px] opacity-50">›</span>
        {showSub && (
          <div
            ref={subRef}
            className="absolute left-full top-0 ml-1 min-w-[150px] rounded-md border border-[var(--bg-secondary)] bg-[var(--bg-deep)] p-1 shadow-xl"
            onMouseLeave={() => setShowSub(false)}
          >
            {[
              {
                label: 'Body',
                icon: '¶',
                cmd: (e: import('@tiptap/core').Editor) => e.chain().focus().setParagraph().run(),
              },
              {
                label: 'Heading 1',
                icon: 'H1',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleHeading({ level: 1 }).run(),
              },
              {
                label: 'Heading 2',
                icon: 'H2',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleHeading({ level: 2 }).run(),
              },
              {
                label: 'Heading 3',
                icon: 'H3',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleHeading({ level: 3 }).run(),
              },
              {
                label: 'Quote',
                icon: '"',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleBlockquote().run(),
              },
              {
                label: 'Bullet list',
                icon: '•',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleBulletList().run(),
              },
              {
                label: 'Numbered list',
                icon: '1.',
                cmd: (e: import('@tiptap/core').Editor) =>
                  e.chain().focus().toggleOrderedList().run(),
              },
            ].map(item => (
              <div key={item.label} className={row} onClick={() => run(item.cmd)}>
                <span className="w-5 text-center text-[10px] opacity-60">{item.icon}</span>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={sep} />

      <div
        className={row}
        onClick={() => {
          document.execCommand('cut');
          onClose();
        }}
      >
        Cut
      </div>
      <div
        className={row}
        onClick={() => {
          document.execCommand('copy');
          onClose();
        }}
      >
        Copy
      </div>
      <div
        className={row}
        onClick={() => {
          document.execCommand('paste');
          onClose();
        }}
      >
        Paste
      </div>
      <div
        className={row}
        onClick={() => {
          editor.chain().focus().selectAll().run();
          onClose();
        }}
      >
        Select all
      </div>
    </div>,
    document.body
  );
};

// ── Editor ────────────────────────────────────────────────────────────────────

interface Props {
  value: string;
  onUpdate: (newValue: string) => void;
  placeholder?: string;
}

const RichTextEditor: React.FC<Props> = ({ value, onUpdate, placeholder = '…' }) => {
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);

  const editor = useEditor({
    extensions: [StarterKit],
    content: value || '',
    onUpdate: ({ editor }) => {
      onUpdate(editor.getHTML());
    },
  });

  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value || '');
    }
  }, [value, editor]);

  if (!editor) return null;

  const isEmpty = editor.getText().trim() === '';

  return (
    <div
      className="relative flex flex-1 flex-col text-[var(--text-primary)]"
      onContextMenu={e => {
        e.preventDefault();
        e.stopPropagation();
        setMenuPos({ x: e.clientX, y: e.clientY });
      }}
    >
      {isEmpty && (
        <div className="pointer-events-none absolute inset-0 select-none px-3 py-2 text-xs text-[var(--text-muted)]">
          {placeholder}
        </div>
      )}
      <div
        onClick={() => editor.commands.focus()}
        className="card-ruled flex flex-1 cursor-text flex-col px-3 py-2"
      >
        <EditorContent
          editor={editor}
          className="EditorContent flex max-w-none flex-1 flex-col text-left text-xs leading-snug focus:outline-none"
        />
      </div>

      {menuPos && (
        <FormatContextMenu pos={menuPos} editor={editor} onClose={() => setMenuPos(null)} />
      )}
    </div>
  );
};

export default RichTextEditor;
