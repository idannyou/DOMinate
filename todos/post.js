class Post {
  constructor(task, actions) {
    const card = document.querySelector('#note-template').content.firstElementChild.cloneNode(true);
    this.element = card;
    card.dataset.id = task.id;
    card.dataset.category = task.category;
    card.querySelector('.category').textContent = task.category;
    card.querySelector('h3').textContent = task.title;
    card.querySelector('.description').textContent = task.notes;
    if (task.gif) {
      const img = document.createElement('img');
      img.src = task.gif;
      img.alt = task.gifAlt || 'Animated sticker';
      img.draggable = false;
      img.addEventListener('error', () => { img.src = './images/stationery.gif'; }, { once: true });
      card.querySelector('.note-foot').before(img);
    }
    const edit = card.querySelector('.edit');
    edit.setAttribute('aria-label', 'Edit ' + task.title);
    DOMinate(edit).on('click', () => actions.edit(task));

    const toggle = card.querySelector('.toggle');
    toggle.setAttribute('aria-label', (task.done ? 'Reopen ' : 'Complete ') + task.title);
    toggle.title = task.done ? 'Move back to To do' : 'Mark as complete';
    toggle.querySelector('.toggle-label').textContent = task.done ? 'Done' : 'Mark done';
    toggle.querySelector('.check').textContent = task.done ? '✓' : '';
    DOMinate(toggle).on('click', () => actions.move(task, !task.done));
    if (task.pos) {
      const map = card.querySelector('.post-map');
      map.hidden = false;
      map.setAttribute('aria-label', 'Location for ' + task.title);
      DOMinate(map).on('click', () => actions.map(task));
    }
  }
}
module.exports = Post;
