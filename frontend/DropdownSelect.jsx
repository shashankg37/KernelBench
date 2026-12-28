import { Children, Fragment, isValidElement, useId, useRef, useState } from 'react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '../src/components/lightswind/dropdown-menu';

function textContent(value) {
  return Children.toArray(value).map(child => isValidElement(child) ? textContent(child.props.children) : String(child)).join('');
}

function collectOptions(children) {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement(child)) return [];
    if (child.type === Fragment || child.type === 'optgroup') return collectOptions(child.props.children);
    if (child.type !== 'option') return [];
    return [{ value: String(child.props.value ?? textContent(child.props.children)), label: child.props.children, disabled: child.props.disabled }];
  });
}

// Keep existing select call sites and form values while sharing Lightswind menus.
export default function DropdownSelect({ children, value, defaultValue, onChange, name, id, disabled, className = '', ...props }) {
  const options = collectOptions(children);
  const [internalValue, setInternalValue] = useState(() => String(defaultValue ?? options[0]?.value ?? ''));
  const currentValue = String(value ?? internalValue);
  const selected = options.find(option => option.value === currentValue) ?? options[0];
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const menu = useRef(null);
  const focusLast = useRef(false);
  const generatedId = useId();
  const triggerId = id || generatedId;
  const menuId = `${triggerId}-menu`;
  const search = useRef({ text: '', time: 0 });

  function focusItem(node) {
    menu.current = node;
    if (!node) return;
    const items = [...node.querySelectorAll('[role="menuitemradio"]:not([aria-disabled="true"])')];
    const target = focusLast.current ? items.at(-1) : items.find(item => item.getAttribute('aria-checked') === 'true') || items[0];
    target?.focus({ preventScroll: true });
  }

  function choose(option) {
    if (disabled || option.disabled) return;
    setInternalValue(option.value);
    setOpen(false);
    const target = { value: option.value, name, id: triggerId };
    onChange?.({ target, currentTarget: target });
    trigger.current?.focus({ preventScroll: true });
  }

  function navigate(event) {
    const items = [...menu.current.querySelectorAll('[role="menuitemradio"]:not([aria-disabled="true"])')];
    const index = items.indexOf(document.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = items[(index + 1) % items.length];
    else if (event.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length];
    else if (event.key === 'Home') next = items[0];
    else if (event.key === 'End') next = items.at(-1);
    else if (event.key === 'Tab') {
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
      return;
    } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      search.current.text = (now - search.current.time > 600 ? '' : search.current.text) + event.key.toLowerCase();
      search.current.time = now;
      const ordered = [...items.slice(index + 1), ...items.slice(0, index + 1)];
      next = ordered.find(item => item.textContent.trim().toLowerCase().startsWith(search.current.text));
    }
    if (next) { event.preventDefault(); next.focus({ preventScroll: true }); }
  }

  return <DropdownMenu open={open && !disabled} onOpenChange={setOpen}>
    {name && <input type="hidden" name={name} value={currentValue} disabled={disabled} />}
    <DropdownMenuTrigger {...props} id={triggerId} aria-label={props["aria-label"] ? textContent(selected?.label) + " — " + props["aria-label"] : undefined} ref={trigger} disabled={disabled}
      className={`kb-dropdown-trigger ${className}`} aria-haspopup="menu" aria-expanded={open && !disabled} aria-controls={open ? menuId : undefined}
      onKeyDown={event => {
        props.onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
          event.preventDefault();
          focusLast.current = event.key === 'ArrowUp';
          setOpen(true);
        }
      }}>
      <span className="kb-dropdown-value">{selected?.label ?? 'Select…'}</span>
      <svg className="kb-dropdown-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m6 9 6 6 6-6" /></svg>
    </DropdownMenuTrigger>
    <DropdownMenuContent ref={focusItem} id={menuId} role="menu" aria-labelledby={triggerId} align="start" sideOffset={6}
      className="kb-dropdown-menu" onKeyDown={navigate}>
      {options.map(option => <DropdownMenuItem key={option.value} role="menuitemradio" aria-checked={option.value === currentValue}
        aria-disabled={option.disabled || undefined} disabled={option.disabled} tabIndex={-1}
        className="kb-dropdown-item" onClick={() => choose(option)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(option); }
        }}>
        <span className="kb-dropdown-option-label">{option.label}</span>
        {option.value === currentValue && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 4 4L19 6" /></svg>}
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
