import { motion, useReducedMotion } from 'motion/react';

export default function NavButton({ href, onClick, type = 'button', className = '', children, ...props }) {
  const reducedMotion = useReducedMotion();
  function navigate(event) {
    onClick?.(event);
    if (event.defaultPrevented || !href) return;
    if (href.startsWith('#')) {
      const target = document.getElementById(href.slice(1));
      if (target) { target.tabIndex = -1; target.focus(); target.scrollIntoView(); }
    } else location.assign(href);
  }
  return <motion.button {...props} type={type} initial="rest" whileHover={reducedMotion ? undefined : 'hover'} whileTap={reducedMotion ? undefined : 'tap'} className={`navigation-button ${className}`} onClick={navigate}>{children}</motion.button>;
}
