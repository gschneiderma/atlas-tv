import React from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Home,
  ListVideo,
  Search,
  Tv,
} from 'lucide-react';
import { CatalogStats, NavTab, StreamingProvider } from '../types';

interface SidebarProps {
  activeTab: NavTab;
  activeProviderId: string;
  providers: StreamingProvider[];
  onSelectTab: (tab: NavTab) => void;
  onSelectProvider: (providerId: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenSearch: () => void;
  stats: CatalogStats;
  favoritesCount: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  activeProviderId,
  providers,
  onSelectTab,
  onSelectProvider,
  collapsed,
  onToggleCollapse,
  onOpenSearch,
  stats,
  favoritesCount,
}) => {
  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'home', label: 'Início', icon: <Home size={19} strokeWidth={1.75} /> },
    {
      id: 'live',
      label: 'TV ao Vivo',
      icon: <Tv size={19} strokeWidth={1.75} />,
      badge: stats.liveChannels,
    },
    {
      id: 'library',
      label: 'Minha Lista',
      icon: <Bookmark size={19} strokeWidth={1.75} />,
      badge: favoritesCount > 0 ? favoritesCount : undefined,
    },
    {
      id: 'playlists',
      label: 'Listas & Addons',
      icon: <ListVideo size={19} strokeWidth={1.75} />,
    },
  ];

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-scroll" style={{ width: '100%' }}>
        <div className="brand-row">
          <img src="/atlas-ribbon.png" alt="ATLAS TV" className="brand-logo" />
          {!collapsed && (
            <div className="brand-title">
              ATLAS <span>TV</span>
            </div>
          )}
        </div>

        <nav className="nav-list" aria-label="Navegação principal">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => onSelectTab(item.id)}
              title={collapsed ? item.label : undefined}
            >
              {item.icon}
              {!collapsed && <span>{item.label}</span>}
              {!collapsed && item.badge !== undefined && (
                <span className="nav-badge tabular-nums">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        {providers.length > 0 && (
          <div style={{ marginTop: 6 }}>
            {!collapsed && <div className="sidebar-section-label">STREAMINGS</div>}
            <nav className="nav-list" aria-label="Catálogos de Streaming">
              {providers.map((p) => {
                const isActive = activeTab === 'streaming' && activeProviderId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`nav-btn ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectProvider(p.id)}
                    title={collapsed ? p.name : undefined}
                  >
                    <span className="provider-badge" style={{ background: p.color }}>
                      {p.short}
                    </span>
                    {!collapsed && <span>{p.name}</span>}
                  </button>
                );
              })}
            </nav>
          </div>
        )}
      </div>

      <div className="sidebar-footer" style={{ width: '100%' }}>
        <button
          type="button"
          className="search-trigger"
          onClick={onOpenSearch}
          title="Busca Rápida (Ctrl+K)"
          style={collapsed ? { justifyContent: 'center', padding: 11 } : undefined}
        >
          <Search size={17} strokeWidth={1.75} />
          {!collapsed && <span>Buscar...</span>}
          {!collapsed && <span className="kbd-chip">Ctrl K</span>}
        </button>

        <button
          type="button"
          className="nav-btn"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        >
          {collapsed ? <ChevronRight size={18} strokeWidth={1.75} /> : <ChevronLeft size={18} strokeWidth={1.75} />}
          {!collapsed && <span>Recolher menu</span>}
        </button>
      </div>
    </aside>
  );
};
