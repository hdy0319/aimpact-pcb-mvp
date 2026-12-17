import {Button} from './button.js';
import {attrs, cx, escape} from './html.js';

/**
 * Dialog — native <dialog> shell (focus trap, Esc to close, backdrop come from the platform).
 *
 * size   'md' (690px) | 'lg' (880px)
 * form   wraps header/body/footer in <form id=formId> so the footer's submit button submits it
 * Open with element.showModal(); any [data-dialog-close] button closes it.
 */
export function Dialog({id, title, eyebrow, body = '', footer = '', size = 'md', formId} = {}) {
  const titleId = `${id}-title`;
  const inner = `<header class="ui-dialog__header"><div>${eyebrow ? `<p class="ui-dialog__eyebrow">${escape(eyebrow)}</p>` : ''}<h2 id="${titleId}">${escape(title)}</h2></div>
      ${Button({label: '닫기', icon: 'close', iconOnly: true, variant: 'ghost', attrs: {'data-dialog-close': ''}})}</header>
    <div class="ui-dialog__body">${body}</div>
    ${footer ? `<footer class="ui-dialog__footer">${footer}</footer>` : ''}`;
  return `<dialog${attrs({id, class: cx('ui-dialog', `ui-dialog--${size}`), 'aria-labelledby': titleId})}>${formId ? `<form id="${formId}">${inner}</form>` : inner}</dialog>`;
}

/** Wire [data-dialog-close] buttons and backdrop clicks for a mounted dialog. */
export function bindDialog(dialog) {
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-dialog-close]') || event.target === dialog) dialog.close();
  });
}
