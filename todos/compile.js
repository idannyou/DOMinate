/******/ (function(modules) { // webpackBootstrap
/******/ 	// The module cache
/******/ 	var installedModules = {};

/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {

/******/ 		// Check if module is in cache
/******/ 		if(installedModules[moduleId])
/******/ 			return installedModules[moduleId].exports;

/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = installedModules[moduleId] = {
/******/ 			exports: {},
/******/ 			id: moduleId,
/******/ 			loaded: false
/******/ 		};

/******/ 		// Execute the module function
/******/ 		modules[moduleId].call(module.exports, module, module.exports, __webpack_require__);

/******/ 		// Flag the module as loaded
/******/ 		module.loaded = true;

/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}


/******/ 	// expose the modules object (__webpack_modules__)
/******/ 	__webpack_require__.m = modules;

/******/ 	// expose the module cache
/******/ 	__webpack_require__.c = installedModules;

/******/ 	// __webpack_public_path__
/******/ 	__webpack_require__.p = "";

/******/ 	// Load entry module and return exports
/******/ 	return __webpack_require__(0);
/******/ })
/************************************************************************/
/******/ ([
function(module, exports, __webpack_require__) {
const Post = __webpack_require__(1);
const TaskMap = __webpack_require__(2);

const storageKey = 'dominate.task-board.v1';
const starterTasks = [
  { id: 'plan', title: 'Plan the week', notes: 'Pick three priorities for the days ahead.', category: 'Work', done: false },
  { id: 'market', title: 'Visit the farmers market', notes: 'Fresh flowers, coffee beans, and something seasonal.', category: 'Personal', done: false },
  { id: 'sketch', title: 'Sketch a few ideas', notes: 'Fill a page in the sketchbook.', category: 'Creative', done: false },
  { id: 'desk', title: 'Tidy up the desk', notes: 'Make a little room for the next project.', category: 'Personal', done: true },
  { id: 'brief', title: 'Send the project brief', notes: 'Share the first draft with the team.', category: 'Work', done: true }
];

DOMinate(() => {
  const get = selector => document.querySelector(selector);
  let tasks = starterTasks.slice();
  let layout = 'board';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Array.isArray(saved.tasks)) {
      tasks = saved.tasks;
      layout = saved.layout === 'list' ? 'list' : 'board';
    }
  } catch { /* The board also works when browser storage is unavailable. */ }

  let location;
  let editing;
  let dragged;
  let timer;
  const editor = get('#editor');
  const map = new TaskMap(get('#map-dialog'));
  function announce(message) {
    get('#message').textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => { get('#message').textContent = ''; }, 4000);
  }
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({ tasks, layout })); }
    catch { announce('Browser storage is unavailable. Changes will last for this session.'); }
  }
  function edit(task) {
    editing = task;
    get('#editor-title').textContent = task ? 'Edit task' : 'New task';
    get('#task-title').value = task?.title || '';
    get('#details').value = task?.notes || '';
    get('#category').value = task?.category || 'Personal';
    get('#delete-task').hidden = !task;
    editor.showModal();
    get('#task-title').focus();
  }
  function move(task, done) {
    if (task.done === done) return;
    task.done = done;
    render();
    save();
    focusCard(task.id, '.toggle');
    announce(done ? 'Task completed.' : 'Task moved to To do.');
  }
  function focusCard(id, control) {
    const card = Array.from(document.querySelectorAll('.note')).find(note => note.dataset.id === id);
    card?.querySelector(control)?.focus({ preventScroll: true });
  }
  function showMap(task) {
    map.open(task, save).catch(() => { get('#map').textContent = 'The map could not load. Check your connection and try again.'; });
  }
  function render() {
    get('#to-dos').replaceChildren();
    get('#finish').replaceChildren();
    let done = 0;
    tasks.forEach(task => {
      const note = new Post(task, { edit, move, map: showMap });
      DOMinate(task.done ? '#finish' : '#to-dos').append(note.element);
      if (task.done) done++;
    });
    get('#done-count').textContent = done;
    get('#open-count').textContent = tasks.length - done;
    get('#clear').disabled = done === 0;
    get('#progress').max = tasks.length || 1;
    get('#progress').value = done;
    get('#summary').textContent = done + ' of ' + tasks.length + ' tasks complete';
  }
  function setLayout(value) {
    layout = value;
    get('#lanes').classList.toggle('list', layout === 'list');
    get('#board-view').setAttribute('aria-pressed', layout === 'board');
    get('#list-view').setAttribute('aria-pressed', layout === 'list');
  }
  function createTask(fields) {
    return Object.assign({ id: globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2), pos: location, done: false }, fields);
  }
  DOMinate('.add-task').on('click', () => edit(null));
  DOMinate('.close').on('click', event => event.currentTarget.closest('dialog').close());
  DOMinate('#task-form').on('submit', event => {
    event.preventDefault();
    const title = get('#task-title');
    if (!title.value.trim()) {
      title.setCustomValidity('Enter a task name.');
      title.reportValidity();
      return;
    }
    const fields = { title: title.value.trim(), notes: get('#details').value.trim(), category: get('#category').value };
    const task = editing || createTask(fields);
    if (editing) Object.assign(task, fields);
    else tasks.unshift(task);
    editor.close();
    render();
    save();
    focusCard(task.id, '.edit');
  });
  DOMinate('#task-title').on('input', event => event.target.setCustomValidity(''));
  editor.addEventListener('close', () => get('#task-title').setCustomValidity(''));
  DOMinate('#delete-task').on('click', () => {
    tasks = tasks.filter(task => task !== editing);
    editor.close();
    render();
    save();
    get('.add-task').focus();
    announce('Task deleted.');
  });
  DOMinate('#clear').on('click', () => {
    tasks = tasks.filter(task => !task.done);
    render();
    save();
    get('.add-task').focus();
    announce('Completed tasks cleared.');
  });
  for (const value of ['board', 'list']) {
    DOMinate('#' + value + '-view').on('click', () => { setLayout(value); save(); });
  }
  DOMinate('#location').on('click', () => {
    const button = get('#location');
    if (!navigator.geolocation) return announce('Location is unavailable in this browser.');
    button.disabled = true;
    button.querySelector('span').textContent = 'Locating…';
    navigator.geolocation.getCurrentPosition(result => {
      location = { lat: result.coords.latitude, lng: result.coords.longitude };
      button.querySelector('span').textContent = 'Location enabled';
      announce('New tasks will include this location.');
    }, () => {
      button.disabled = false;
      button.querySelector('span').textContent = 'Enable location';
      announce('Location unavailable. Check your browser’s location permission.');
    }, { timeout: 10000 });
  });
  DOMinate('#gif').on('click', async () => {
    const button = get('#gif');
    button.disabled = true;
    let fields = { title: 'Stationery break', notes: '', category: 'Creative', gif: './images/stationery.gif', gifAlt: 'An illustrated pencil and stack of notes' };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch('https://api.giphy.com/v1/gifs/random?api_key=dc6zaTOxFJmzC&rating=pg', { signal: controller.signal });
      if (response.ok) {
        const { data } = await response.json();
        const url = data?.images?.original?.url || data?.image_original_url;
        if (url) fields = { ...fields, title: data.title || 'GIF break', gif: url, gifAlt: data.title || 'Animated GIF' };
      }
    } catch { /* Use the bundled animated sticker when Giphy is unavailable. */ }
    finally { clearTimeout(timeout); button.disabled = false; }
    tasks.unshift(createTask(fields));
    render();
    save();
    announce('GIF added to To do.');
  });
  DOMinate('#lanes').on('dragstart', event => {
    const card = event.target.closest('.note');
    if (!card) return;
    dragged = tasks.find(task => task.id === card.dataset.id);
    event.dataTransfer.setData('text/plain', card.dataset.id);
    event.dataTransfer.effectAllowed = 'move';
  });
  DOMinate('.lane').on('dragover', event => {
    if (!dragged) return;
    event.preventDefault();
    event.currentTarget.classList.add('over');
  });
  DOMinate('.lane').on('dragleave', event => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('over');
  });
  function endDrag() {
    dragged = null;
    DOMinate('.lane').removeClass('over');
  }
  DOMinate('.lane').on('drop', event => {
    if (!dragged) return;
    event.preventDefault();
    move(dragged, event.currentTarget.dataset.state === 'done');
    endDrag();
  });
  DOMinate('#lanes').on('dragend', endDrag);
  const today = new Date();
  get('#today').dateTime = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
  get('#today').textContent = today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  setLayout(layout);
  render();
});
},
function(module, exports, __webpack_require__) {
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
},
function(module, exports, __webpack_require__) {
let mapsReady;
function loadMaps() {
  if (window.google?.maps?.places) return Promise.resolve();
  if (!mapsReady) {
    mapsReady = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://maps.googleapis.com/maps/api/js?key=AIzaSyAPjYkDq0-iiCd6W5-qCw46J-r0EW39L1U&libraries=places';
      script.onload = () => window.google?.maps?.places ? resolve() : reject(new Error('Maps unavailable'));
      script.onerror = reject;
      document.head.append(script);
    }).catch(error => { mapsReady = null; throw error; });
  }
  return mapsReady;
}

class TaskMap {
  constructor(dialog) {
    this.dialog = dialog;
    this.container = dialog.querySelector('#map');
    this.visit = 0;
    this.cleanup = () => {};
    dialog.addEventListener('close', () => {
      this.visit++;
      this.cleanup();
      this.container.replaceChildren();
    });
  }

  async open(task, save) {
    const visit = ++this.visit;
    this.container.textContent = 'Loading map…';
    this.dialog.showModal();
    await loadMaps();
    if (visit !== this.visit) return;
    this.container.replaceChildren();
    const maps = window.google.maps;
    const map = new maps.Map(this.container, { center: task.place || task.pos, zoom: 13, fullscreenControl: false });
    const origin = new maps.Marker({ map, position: task.pos });
    const marker = new maps.Marker({ map, position: task.place });
    const select = latLng => {
      marker.setPosition(latLng);
      task.place = latLng.toJSON();
      save();
    };
    const input = document.createElement('input');
    input.id = 'pac-input';
    input.placeholder = 'Search places';
    input.setAttribute('aria-label', 'Search places');
    map.controls[maps.ControlPosition.TOP_LEFT].push(input);
    const previous = new Set(document.querySelectorAll('.pac-container'));
    const search = new maps.places.SearchBox(input);
    // Google appends suggestions to the body. Keep them inside the modal's focus boundary.
    const moveSuggestions = () => {
      document.querySelectorAll('body > .pac-container').forEach(node => {
        if (!previous.has(node)) this.dialog.append(node);
      });
    };
    const observer = new MutationObserver(moveSuggestions);
    observer.observe(document.body, { childList: true });
    moveSuggestions();
    const listeners = [
      map.addListener('click', event => select(event.latLng)),
      map.addListener('bounds_changed', () => search.setBounds(map.getBounds())),
      search.addListener('places_changed', () => {
        const place = search.getPlaces()?.find(item => item.geometry?.location);
        if (!place) return;
        select(place.geometry.location);
        if (place.geometry.viewport) map.fitBounds(place.geometry.viewport);
        else map.panTo(place.geometry.location);
      })
    ];
    this.cleanup = () => {
      observer.disconnect();
      listeners.forEach(listener => listener.remove());
      origin.setMap(null);
      marker.setMap(null);
      this.dialog.querySelectorAll('.pac-container').forEach(node => node.remove());
      this.cleanup = () => {};
    };
  }
}
module.exports = TaskMap;
}
]);
