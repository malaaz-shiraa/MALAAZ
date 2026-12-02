import { Check, ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

// Shared popup primitives: a custom Select (listbox) and an actions Menu.
//
// Both follow the WAI-ARIA patterns: the trigger is a button; while open,
// focus sits on the list, which exposes the active option through
// aria-activedescendant. Keyboard: ArrowUp/ArrowDown, Home/End, typeahead,
// Enter/Space to choose, Escape to close (focus returns to the trigger),
// Tab closes. Pointer: click outside closes. Disabled entries are skipped.
// The list opens upwards when there is not enough room below inside its
// scroll container (e.g. the chat transcript).

const MIN_MENU_HEIGHT = 160;
const PREFERRED_MENU_HEIGHT = 300;

function scrollBoundary(element) {
  let node = element?.parentElement;
  while (node && node !== document.body) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

function usePopupList({ items, initialIndex, onChoose }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState({ up: false, maxHeight: null });
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const typeahead = useRef({ text: '', timer: 0 });

  const enabledIndex = useCallback(
    (start, step) => {
      if (!items.length) return -1;
      for (let offset = 0; offset < items.length; offset += 1) {
        const index =
          (((start + step * offset) % items.length) + items.length) %
          items.length;
        if (!items[index].disabled) return index;
      }
      return -1;
    },
    [items],
  );

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setActive(-1);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openList = useCallback(
    (focusIndex) => {
      const start =
        focusIndex ??
        (initialIndex >= 0 && !items[initialIndex]?.disabled
          ? initialIndex
          : enabledIndex(0, 1));
      // Measure the room around the trigger inside its scroll container.
      const trigger = triggerRef.current;
      if (trigger?.getBoundingClientRect) {
        const rect = trigger.getBoundingClientRect();
        const boundary = scrollBoundary(trigger)?.getBoundingClientRect() ?? {
          top: 0,
          bottom: window.innerHeight,
        };
        const below = boundary.bottom - rect.bottom - 8;
        const above = rect.top - boundary.top - 8;
        const up = below < PREFERRED_MENU_HEIGHT && above > below;
        const room = up ? above : below;
        setPlacement({
          up,
          maxHeight:
            room > 0
              ? Math.max(
                  MIN_MENU_HEIGHT,
                  Math.min(PREFERRED_MENU_HEIGHT, Math.floor(room)),
                )
              : null,
        });
      }
      setActive(start);
      setOpen(true);
    },
    [enabledIndex, initialIndex, items],
  );

  // Focus the list once it is rendered; keep the active option in view.
  useEffect(() => {
    if (open) listRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  // Click (or touch) outside dismisses without stealing focus.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [close, open]);

  useEffect(() => () => window.clearTimeout(typeahead.current.timer), []);

  function choose(index) {
    const item = items[index];
    if (!item || item.disabled) return;
    close(true);
    onChoose(item);
  }

  function onTriggerKeyDown(event) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openList(
        event.key === 'ArrowUp'
          ? enabledIndex(items.length - 1, -1)
          : undefined,
      );
    }
  }

  function onListKeyDown(event) {
    // Keep Escape (and every other key) away from page-level handlers, such
    // as the chat widget, which closes on Escape.
    event.stopPropagation();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((current) => enabledIndex(current + 1, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((current) => enabledIndex(current - 1, -1));
        break;
      case 'Home':
        event.preventDefault();
        setActive(enabledIndex(0, 1));
        break;
      case 'End':
        event.preventDefault();
        setActive(enabledIndex(items.length - 1, -1));
        break;
      case ' ':
        // While typing ahead ("مركز ال…"), a space is part of the search.
        if (typeahead.current.text) {
          event.preventDefault();
          searchAhead(event.key);
          break;
        }
        event.preventDefault();
        choose(active);
        break;
      case 'Enter':
        event.preventDefault();
        choose(active);
        break;
      case 'Escape':
        event.preventDefault();
        close(true);
        break;
      case 'Tab':
        close(false);
        break;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
          searchAhead(event.key);
        }
    }
  }

  function searchAhead(key) {
    const state = typeahead.current;
    window.clearTimeout(state.timer);
    state.text += key.toLocaleLowerCase('ar');
    state.timer = window.setTimeout(() => {
      state.text = '';
    }, 700);
    const match = items.findIndex(
      (item) =>
        !item.disabled &&
        item.label.toLocaleLowerCase('ar').startsWith(state.text),
    );
    if (match >= 0) setActive(match);
  }

  return {
    open,
    active,
    setActive,
    placement,
    rootRef,
    triggerRef,
    listRef,
    openList,
    close,
    choose,
    onTriggerKeyDown,
    onListKeyDown,
  };
}

function listStyle(placement) {
  return placement.maxHeight ? { maxHeight: placement.maxHeight } : undefined;
}

/**
 * Custom single-choice select.
 * options: [{ value, label, description?, disabled? }]
 */
export function Select({
  id,
  label,
  value,
  options,
  onChange,
  placeholder = 'اختار',
  disabled = false,
  className = '',
}) {
  const generated = useId();
  const baseId = id ?? `select-${generated.replace(/:/g, '')}`;
  const labelId = `${baseId}-label`;
  const listId = `${baseId}-list`;
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];
  const popup = usePopupList({
    items: options,
    initialIndex: selectedIndex,
    onChoose: (option) => onChange(option.value, option),
  });

  return (
    <div
      className={`dropdown ${popup.open ? 'is-open' : ''} ${className}`}
      ref={popup.rootRef}
    >
      <span className="dropdown-label" id={labelId}>
        {label}
      </span>
      <button
        type="button"
        id={baseId}
        ref={popup.triggerRef}
        className="dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={popup.open}
        aria-controls={popup.open ? listId : undefined}
        aria-labelledby={`${labelId} ${baseId}`}
        disabled={disabled}
        onClick={() => (popup.open ? popup.close(false) : popup.openList())}
        onKeyDown={popup.onTriggerKeyDown}
      >
        <span className={`dropdown-value ${selected ? '' : 'is-placeholder'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className="dropdown-chevron" aria-hidden="true" />
      </button>
      {popup.open && (
        <ul
          id={listId}
          ref={popup.listRef}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          aria-activedescendant={
            popup.active >= 0 ? `${listId}-${popup.active}` : undefined
          }
          className={`dropdown-menu ${popup.placement.up ? 'opens-up' : ''}`}
          style={listStyle(popup.placement)}
          onKeyDown={popup.onListKeyDown}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className={[
                'dropdown-option',
                index === popup.active && 'is-active',
                option.value === value && 'is-selected',
                option.disabled && 'is-disabled',
              ]
                .filter(Boolean)
                .join(' ')}
              onPointerEnter={() => !option.disabled && popup.setActive(index)}
              onClick={() => popup.choose(index)}
            >
              <span className="dropdown-option-text">
                <span>{option.label}</span>
                {option.description && <small>{option.description}</small>}
              </span>
              {option.value === value && (
                <Check className="dropdown-check" aria-hidden="true" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Actions menu opened from an icon button.
 * items: [{ id, label, icon?, onSelect, disabled?, tone? }]
 */
export function Menu({
  label,
  icon: Icon,
  items,
  align = 'start',
  className = '',
}) {
  const generated = useId();
  const baseId = `menu-${generated.replace(/:/g, '')}`;
  const listId = `${baseId}-list`;
  const popup = usePopupList({
    items,
    initialIndex: -1,
    onChoose: (item) => item.onSelect(),
  });

  return (
    <div
      className={`dropdown dropdown-menu-root align-${align} ${popup.open ? 'is-open' : ''} ${className}`}
      ref={popup.rootRef}
    >
      <button
        type="button"
        id={baseId}
        ref={popup.triggerRef}
        className="btn btn-ghost btn-icon dropdown-icon-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={popup.open}
        aria-controls={popup.open ? listId : undefined}
        onClick={() => (popup.open ? popup.close(false) : popup.openList())}
        onKeyDown={popup.onTriggerKeyDown}
      >
        {Icon && <Icon className="btn-glyph" aria-hidden="true" />}
      </button>
      {popup.open && (
        <ul
          id={listId}
          ref={popup.listRef}
          role="menu"
          tabIndex={-1}
          aria-labelledby={baseId}
          aria-activedescendant={
            popup.active >= 0 ? `${listId}-${popup.active}` : undefined
          }
          className="dropdown-menu is-actions"
          onKeyDown={popup.onListKeyDown}
        >
          {items.map((item, index) => {
            const ItemIcon = item.icon;
            return (
              <li
                key={item.id}
                id={`${listId}-${index}`}
                data-index={index}
                role="menuitem"
                aria-disabled={item.disabled || undefined}
                className={[
                  'dropdown-option',
                  index === popup.active && 'is-active',
                  item.disabled && 'is-disabled',
                  item.tone && `tone-${item.tone}`,
                ]
                  .filter(Boolean)
                  .join(' ')}
                onPointerEnter={() => !item.disabled && popup.setActive(index)}
                onClick={() => popup.choose(index)}
              >
                {ItemIcon && (
                  <ItemIcon className="dropdown-item-icon" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
