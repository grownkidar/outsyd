'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect,useRef,useState } from 'react';
import { ArrowUpRight, ChevronDown, Code2, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react';
import { articlePath } from '../lib/sections.mjs';
import { BrandIcon } from './brand-icon.jsx';
import { SearchDialog } from './search-dialog.jsx';
import { Wordmark } from './wordmark.jsx';

function DocNavigation({navigation,onNavigate,idPrefix}) {
  const pathname = usePathname();
  const [collapsed,setCollapsed] = useState([]);
  useEffect(()=>{
    try { setCollapsed(JSON.parse(sessionStorage.getItem('outsyd-docs:groups') ?? '[]')); } catch { /* Use default groups. */ }
  },[]);

  function toggle(name) {
    const next = collapsed.includes(name) ? collapsed.filter(item=>item!==name) : [...collapsed,name];
    setCollapsed(next);
    try { sessionStorage.setItem('outsyd-docs:groups',JSON.stringify(next)); } catch { /* Keep the current state. */ }
  }
  return <nav className="doc-navigation" aria-label="Documentation">
    <Link className="overview-link" href="/" aria-current={pathname==='/' ? 'page' : undefined} onClick={onNavigate} prefetch={false}>
      <BrandIcon name="discover" size={17}/> Overview
    </Link>
    {navigation.map(group=>{
      const expanded = !collapsed.includes(group.name);
      return <section className="nav-group" key={group.name}>
        <button type="button" aria-expanded={expanded} aria-controls={idPrefix+'-group-'+group.icon} onClick={()=>toggle(group.name)}>
          {group.icon==='code' ? <Code2 size={15} aria-hidden="true"/> : <BrandIcon name={group.icon} size={15}/>}
          <span>{group.name}</span><ChevronDown size={14} aria-hidden="true"/>
        </button>
        <ul id={idPrefix+'-group-'+group.icon} hidden={!expanded}>
          {group.pages.map(page=>{
            const href = articlePath(page.slug);
            return <li key={page.slug}><Link href={href} aria-current={pathname===href ? 'page' : undefined} onClick={onNavigate} prefetch={false}>{page.title}</Link></li>;
          })}
        </ul>
      </section>;
    })}
  </nav>;
}

function ThemeToggle() {
  const [theme,setTheme] = useState('');
  useEffect(()=>{
    const system = matchMedia('(prefers-color-scheme: dark)');
    const update = ()=>setTheme(document.documentElement.dataset.theme ?? (system.matches ? 'dark' : 'light'));
    update();
    system.addEventListener('change',update);
    return ()=>system.removeEventListener('change',update);
  },[]);
  function toggle() {
    const next = theme==='dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem('outsyd-docs:theme',next); } catch { /* Apply the theme for this visit. */ }
  }
  return <button className="icon-button" type="button" aria-label={theme==='dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggle}>
    {theme==='dark' ? <Sun size={18} aria-hidden="true"/> : <Moon size={18} aria-hidden="true"/>}
  </button>;
}

export function DocsShell({navigation,appOrigin,children}) {
  const [navCollapsed,setNavCollapsed] = useState(false);
  const [mobileNav,setMobileNav] = useState(false);
  const [searchOpen,setSearchOpen] = useState(false);
  const mobileButton = useRef(null);
  const drawer = useRef(null);
  const searchButton = useRef(null);

  useEffect(()=>{
    try { setNavCollapsed(sessionStorage.getItem('outsyd-docs:sidebar')==='closed'); } catch { /* Use the default sidebar. */ }
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k') {
        event.preventDefault();
        setMobileNav(false);
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);

  useEffect(()=>{
    if (!mobileNav || !drawer.current) return;
    const dialog = drawer.current;
    const viewport = matchMedia('(min-width: 961px)');
    const closeOnDesktop = event=>{if (event.matches) setMobileNav(false);};
    dialog.showModal();
    viewport.addEventListener('change',closeOnDesktop);
    return ()=>{
      dialog.close();
      viewport.removeEventListener('change',closeOnDesktop);
      if (mobileButton.current?.getClientRects().length) mobileButton.current.focus({preventScroll:true});
    };
  },[mobileNav]);

  function toggleSidebar() {
    setNavCollapsed(!navCollapsed);
    try { sessionStorage.setItem('outsyd-docs:sidebar',navCollapsed ? 'open' : 'closed'); } catch { /* Keep the current state. */ }
  }

  return <div className="docs-app" data-nav-collapsed={navCollapsed}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="docs-header">
      <div className="header-inner">
        <button ref={mobileButton} className="icon-button mobile-menu" type="button" aria-label="Open documentation navigation"
          aria-haspopup="dialog" onClick={()=>setMobileNav(true)}><Menu size={20} aria-hidden="true"/></button>
        <Link className="brand-link" href="/" aria-label="Outsyd Docs home" prefetch={false}>
          <img className="brand-emblem" src="/brand/icon-192.png" alt="" width="31" height="31"/>
          <Wordmark/>
          <span className="brand-label">Docs</span>
        </Link>
        <button className="icon-button desktop-menu" type="button" aria-label={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-controls="docs-sidebar" aria-expanded={!navCollapsed} onClick={toggleSidebar}>
          {navCollapsed ? <PanelLeftOpen size={18} aria-hidden="true"/> : <PanelLeftClose size={18} aria-hidden="true"/>}
        </button>
        <div className="header-search">
          <button ref={searchButton} className="search-trigger" type="button" aria-haspopup="dialog" aria-label="Search docs"
            aria-keyshortcuts="Control+K Meta+K" onClick={()=>setSearchOpen(true)}><Search size={17} aria-hidden="true"/><span>Search docs</span></button>
          <kbd aria-hidden="true">Ctrl / ⌘ K</kbd>
        </div>
        <div className="header-actions">
          <ThemeToggle/>
          <a className="app-link" href={appOrigin}>Open Outsyd <ArrowUpRight size={16} aria-hidden="true"/></a>
        </div>
      </div>
    </header>
    <div className="docs-frame">
      <aside id="docs-sidebar" className="docs-sidebar" hidden={navCollapsed}><DocNavigation navigation={navigation} idPrefix="desktop-docs"/></aside>
      <main className="docs-main" id="main-content" tabIndex={-1}>
        {children}
      </main>
    </div>
    {mobileNav && <dialog ref={drawer} className="nav-drawer" aria-labelledby="navigation-title" onCancel={()=>setMobileNav(false)}
      onClick={event=>{if (event.target===event.currentTarget) setMobileNav(false);}}>
      <div className="drawer-inner">
        <div className="drawer-heading"><h2 id="navigation-title">Documentation</h2><button className="icon-button" type="button"
          aria-label="Close documentation navigation" onClick={()=>setMobileNav(false)}><X size={20} aria-hidden="true"/></button></div>
        <DocNavigation navigation={navigation} idPrefix="mobile-docs" onNavigate={()=>setMobileNav(false)}/>
        <a className="drawer-app" href={appOrigin}>Open Outsyd <ArrowUpRight size={15} aria-hidden="true"/></a>
      </div>
    </dialog>}
    {searchOpen && <SearchDialog trigger={searchButton} close={()=>setSearchOpen(false)}/>}
  </div>;
}
