import { i18n } from '../../i18n/i18n';
import type { CarSpec } from '../../types';

export function createVehicleSelectorCard(car: CarSpec, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.carId = car.id;
  button.className = 'vehicle-card ' + className;
  const thumb = document.createElement('img');
  thumb.alt = '';
  thumb.width = 256;
  thumb.height = 128;
  thumb.addEventListener('error', () => {
    const dot = document.createElement('span');
    dot.className = 'color-swatch';
    dot.style.background = car.primaryHex;
    dot.style.color = car.neonHex;
    thumb.replaceWith(dot);
  }, { once: true });
  thumb.src = `${import.meta.env.BASE_URL}images/cars/${car.id}.webp`;
  const meta = document.createElement('span');
  meta.className = 'vehicle-meta';
  const name = document.createElement('b');
  name.className = 'card-name';
  name.textContent = car.name;
  const badge = document.createElement('span');
  badge.className = 'card-badge';
  badge.textContent = i18n.getCarArchetype(car);
  meta.append(name, badge);
  button.append(thumb, meta);
  return button;
}
