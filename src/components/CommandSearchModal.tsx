import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Search, X } from 'lucide-react';
import { MediaItem } from '../types';
import { MediaLogo } from './MediaArtwork';

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
  channels: MediaItem[];
  onPlayMedia: (item: MediaItem) => void;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  open,
  onClose,
  channels,
  onPlayMedia,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return channels.slice(0, 10);
    }

    return channels
      .filter((c) => c.title.toLowerCase().includes(q) || c.category.toLowerCase().includes(q))
      .sort((a, b) => (a.country === 'BR' ? 0 : 1) - (b.country === 'BR' ? 0 : 1))
      .slice(0, 18);
  }, [query, channels]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={18} color="var(--accent)" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Buscar canais, séries, episódios, filmes ou rádios..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: '0.98rem',
              color: 'var(--text-primary)',
            }}
          />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar busca">
            <X size={16} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>
            CANAIS AO VIVO
          </div>
          {results.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-btn"
              onClick={() => {
                onPlayMedia(item);
                onClose();
              }}
            >
              <div
                style={{
                  width: 28,
                  height: 22,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <MediaLogo src={item.logo} title={item.title} icon={item.categoryIcon} />
              </div>
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.title}
              </span>
              <span className="nav-badge">{item.category}</span>
              <Play size={14} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
