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
