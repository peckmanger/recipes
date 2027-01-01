export const TYPES = [
  ['main', 'Mains', 'Main'],
  ['starter', 'Starters and sides', 'Starter or side'],
  ['baking', 'Baking', 'Baking'],
  ['dessert', 'Desserts', 'Dessert'],
  ['basic', 'Sauces and basics', 'Sauce or basic'],
  ['drink', 'Drinks', 'Drink'],
];
export const SEASONS = [['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']];

/** 45 -> "45 min", 180 -> "3 h", 855 -> "14 h 15", 4500 -> "3 d 3 h" */
export function duration(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  if (m >= 72 * 60) {
    const hours = Math.round(m / 60);
    return `${Math.floor(hours / 24)} d${hours % 24 ? ` ${hours % 24} h` : ''}`;
  }
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;
}

const two = n => String(n).padStart(2, '0');
export const clock = d => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const weekday = (d, style = 'long') => d.toLocaleDateString('en-GB', { weekday: style });
export const isoDate = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Local date and time in the form a datetime-local input uses. */
export const localInput = d => `${isoDate(d)}T${clock(d)}`;

/** "Sat 20:00", with the date once it is more than six days away. */
export function when(d, now = new Date()) {
  const far = Math.abs(d - now) > 6 * 864e5;
  const day = far ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : weekday(d, 'short');
  return `${day} ${clock(d)}`;
}

export const isHeading = ingredient => /:\s*$/.test(ingredient.text);
export const headingName = ingredient => ingredient.text.replace(/\s*:\s*$/, '');
