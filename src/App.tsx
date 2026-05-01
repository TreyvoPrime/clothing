import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Footprints,
  Image as ImageIcon,
  Layers,
  Link2,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shirt,
  Shuffle,
  Sparkles,
  Trash2,
  Watch,
  X,
} from 'lucide-react';

type CategoryId = 'tops' | 'pants' | 'shoes' | 'outerwear' | 'accessories' | 'dresses';
type FilterId = CategoryId | 'all';
type OutfitState = Partial<Record<CategoryId, string>>;

type ClothingItem = {
  id: string;
  title: string;
  link: string;
  category: CategoryId;
  image: string;
  color: string;
  source: string;
  notes: string;
  addedAt: number;
};

type SavedLook = {
  id: string;
  name: string;
  itemIds: string[];
  createdAt: number;
};

type PreviewResponse = {
  title?: string;
  image?: string | null;
  siteName?: string;
  source?: string;
  blocked?: boolean;
  message?: string;
};

const categories = [
  { id: 'tops', label: 'Shirts', slot: 'Top', icon: Shirt },
  { id: 'pants', label: 'Pants', slot: 'Bottom', icon: Layers },
  { id: 'shoes', label: 'Shoes', slot: 'Shoes', icon: Footprints },
  { id: 'outerwear', label: 'Outerwear', slot: 'Layer', icon: Layers },
  { id: 'accessories', label: 'Accessories', slot: 'Accent', icon: Watch },
  { id: 'dresses', label: 'Dresses', slot: 'One piece', icon: Shirt },
] as const;

const categoryById = Object.fromEntries(categories.map((category) => [category.id, category])) as Record<
  CategoryId,
  (typeof categories)[number]
>;

const swatches = ['#171717', '#f4efe7', '#b13b2e', '#2f6f73', '#3d5ca8', '#d8a91f', '#8d6a54'];

const initialForm = {
  link: '',
  title: '',
  category: 'tops' as CategoryId,
  imageUrl: '',
  color: swatches[0],
  notes: '',
};

const coreSlots: CategoryId[] = ['outerwear', 'tops', 'dresses', 'pants', 'shoes'];

function App() {
  const [items, setItems] = useLocalStorage<ClothingItem[]>('clothing-saver-items', []);
  const [outfit, setOutfit] = useLocalStorage<OutfitState>('clothing-saver-outfit', {});
  const [savedLooks, setSavedLooks] = useLocalStorage<SavedLook[]>('clothing-saver-looks', []);
  const [form, setForm] = useState(initialForm);
  const [filter, setFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<{ tone: 'idle' | 'good' | 'warn' | 'busy'; text: string }>({
    tone: 'idle',
    text: '',
  });
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);

  const counts = useMemo(() => {
    return categories.reduce(
      (total, category) => {
        total[category.id] = items.filter((item) => item.category === category.id).length;
        return total;
      },
      {} as Record<CategoryId, number>,
    );
  }, [items]);

  const selectedItems = useMemo(() => {
    return Object.values(outfit)
      .map((id) => items.find((item) => item.id === id))
      .filter(Boolean) as ClothingItem[];
  }, [items, outfit]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return items.filter((item) => {
      const matchesFilter = filter === 'all' || item.category === filter;
      const searchable = `${item.title} ${item.source} ${item.notes} ${categoryById[item.category].label}`.toLowerCase();
      return matchesFilter && (!normalizedQuery || searchable.includes(normalizedQuery));
    });
  }, [filter, items, query]);

  const activeLookNames = selectedItems.map((item) => item.title).join(', ');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const link = normalizeUrl(form.link);
    const imageUrl = form.imageUrl.trim();

    if (!link) {
      setStatus({ tone: 'warn', text: 'Enter a valid clothing link.' });
      return;
    }

    setStatus({ tone: 'busy', text: 'Finding the product image...' });

    let preview: PreviewResponse = {};

    try {
      const response = await fetch(`/api/preview?url=${encodeURIComponent(link)}`);
      if (response.ok) {
        preview = await response.json();
      }
    } catch {
      preview = {};
    }

    const fallbackImage = placeholderImage(form.category, form.color);
    const image = imageUrl || preview.image || fallbackImage;
    const isFallbackImage = image === fallbackImage;
    const newItem: ClothingItem = {
      id: crypto.randomUUID(),
      title: cleanTitle(form.title || preview.title || hostLabel(link)),
      link,
      category: form.category,
      image,
      color: form.color,
      source: cleanTitle(preview.siteName || preview.source || hostLabel(link)),
      notes: form.notes.trim(),
      addedAt: Date.now(),
    };

    setItems((current) => [newItem, ...current]);
    setOutfit((current) => ({ ...current, [newItem.category]: newItem.id }));
    setForm(initialForm);
    setStatus({
      tone: isFallbackImage ? 'warn' : 'good',
      text: isFallbackImage
        ? preview.blocked
          ? 'Saved. This store blocked automatic image lookup, so the piece has a placeholder.'
          : 'Saved with a clean placeholder.'
        : 'Saved and added to the outfit board.',
    });
  }

  function handleImageFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        setForm((current) => ({ ...current, imageUrl: result }));
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  function selectItem(item: ClothingItem) {
    setOutfit((current) => ({ ...current, [item.category]: item.id }));
  }

  function removeItem(itemId: string) {
    setItems((current) => current.filter((item) => item.id !== itemId));
    setOutfit((current) => {
      const next = { ...current };
      for (const category of categories) {
        if (next[category.id] === itemId) {
          delete next[category.id];
        }
      }
      return next;
    });
    setSavedLooks((current) =>
      current
        .map((look) => ({ ...look, itemIds: look.itemIds.filter((id) => id !== itemId) }))
        .filter((look) => look.itemIds.length > 0),
    );
  }

  function clearOutfit() {
    setOutfit({});
  }

  function shuffleOutfit() {
    const next: OutfitState = {};

    for (const category of categories) {
      const categoryItems = items.filter((item) => item.category === category.id);
      if (categoryItems.length) {
        next[category.id] = categoryItems[Math.floor(Math.random() * categoryItems.length)].id;
      }
    }

    setOutfit(next);
  }

  function saveLook() {
    const itemIds = selectedItems.map((item) => item.id);
    if (!itemIds.length) {
      setStatus({ tone: 'warn', text: 'Select pieces before saving a look.' });
      return;
    }

    const look: SavedLook = {
      id: crypto.randomUUID(),
      name: `Look ${savedLooks.length + 1}`,
      itemIds,
      createdAt: Date.now(),
    };

    setSavedLooks((current) => [look, ...current]);
    setStatus({ tone: 'good', text: `${look.name} saved.` });
  }

  function loadLook(look: SavedLook) {
    const next: OutfitState = {};

    for (const itemId of look.itemIds) {
      const item = items.find((candidate) => candidate.id === itemId);
      if (item) {
        next[item.category] = item.id;
      }
    }

    setOutfit(next);
  }

  function handleDrop(categoryId: CategoryId) {
    const item = items.find((candidate) => candidate.id === draggedItemId);
    if (item && item.category === categoryId) {
      selectItem(item);
    }
    setDraggedItemId(null);
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Shirt aria-hidden="true" size={26} />
          </div>
          <div>
            <p>Clothing Saver</p>
            <span>{items.length} pieces saved</span>
          </div>
        </div>

        <form className="save-form" onSubmit={handleSubmit}>
          <div className="form-heading">
            <div>
              <span className="eyebrow">Add piece</span>
              <h2>Save from link</h2>
            </div>
            <button className="icon-button strong" type="submit" aria-label="Save clothing link">
              {status.tone === 'busy' ? <RefreshCw className="spin" size={18} /> : <Plus size={18} />}
            </button>
          </div>

          <label>
            <span>Product link</span>
            <div className="input-with-icon">
              <Link2 size={17} aria-hidden="true" />
              <input
                value={form.link}
                onChange={(event) => setForm((current) => ({ ...current, link: event.target.value }))}
                placeholder="https://store.com/item"
              />
            </div>
          </label>

          <label>
            <span>Name</span>
            <input
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="Black knit tee"
            />
          </label>

          <div className="two-up">
            <label>
              <span>Category</span>
              <select
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({ ...current, category: event.target.value as CategoryId }))
                }
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Color</span>
              <div className="swatch-row" role="radiogroup" aria-label="Color">
                {swatches.map((swatch) => (
                  <button
                    aria-label={`Select ${swatch}`}
                    className={form.color === swatch ? 'swatch active' : 'swatch'}
                    key={swatch}
                    onClick={() => setForm((current) => ({ ...current, color: swatch }))}
                    style={{ background: swatch }}
                    type="button"
                  />
                ))}
              </div>
            </label>
          </div>

          <label>
            <span>Image</span>
            <div className="image-entry">
              <div className="input-with-icon">
                <ImageIcon size={17} aria-hidden="true" />
                <input
                  value={form.imageUrl.startsWith('data:') ? 'Local image selected' : form.imageUrl}
                  onChange={(event) => setForm((current) => ({ ...current, imageUrl: event.target.value }))}
                  placeholder="Optional URL"
                  readOnly={form.imageUrl.startsWith('data:')}
                />
              </div>
              <label className="file-button">
                <ImageIcon size={17} aria-hidden="true" />
                Upload
                <input accept="image/*" onChange={handleImageFile} type="file" />
              </label>
              {form.imageUrl ? (
                <button
                  className="icon-button image-clear"
                  onClick={() => setForm((current) => ({ ...current, imageUrl: '' }))}
                  type="button"
                  aria-label="Clear selected image"
                >
                  <X size={17} />
                </button>
              ) : null}
            </div>
          </label>

          <label>
            <span>Notes</span>
            <textarea
              value={form.notes}
              onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
              placeholder="Fit, texture, season"
              rows={3}
            />
          </label>

          {status.text ? <p className={`status ${status.tone}`}>{status.text}</p> : null}
        </form>

        <nav className="category-nav" aria-label="Wardrobe categories">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')} type="button">
            <span>All pieces</span>
            <strong>{items.length}</strong>
          </button>
          {categories.map((category) => {
            const Icon = category.icon;
            return (
              <button
                className={filter === category.id ? 'active' : ''}
                key={category.id}
                onClick={() => setFilter(category.id)}
                type="button"
              >
                <span>
                  <Icon size={17} aria-hidden="true" />
                  {category.label}
                </span>
                <strong>{counts[category.id]}</strong>
              </button>
            );
          })}
        </nav>
      </aside>

      <section className="workspace">
        <header className="workspace-header">
          <div>
            <span className="eyebrow">Outfit board</span>
            <h1>{selectedItems.length ? activeLookNames : 'Pick pieces into a look'}</h1>
          </div>
          <div className="header-actions">
            <button className="text-button" onClick={shuffleOutfit} type="button">
              <Shuffle size={17} aria-hidden="true" />
              Shuffle
            </button>
            <button className="text-button accent" onClick={saveLook} type="button">
              <Save size={17} aria-hidden="true" />
              Save look
            </button>
            <button className="icon-button" onClick={clearOutfit} type="button" aria-label="Clear outfit">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="studio-grid">
          <section className="outfit-stage" aria-label="Current outfit">
            <div className="stage-backdrop">
              <div className="fit-stack">
                {coreSlots.map((categoryId) => {
                  const item = items.find((candidate) => candidate.id === outfit[categoryId]);
                  return (
                    <OutfitSlot
                      categoryId={categoryId}
                      item={item}
                      key={categoryId}
                      onDropItem={handleDrop}
                    />
                  );
                })}
              </div>
              <div className="accessory-column">
                <OutfitSlot
                  categoryId="accessories"
                  compact
                  item={items.find((candidate) => candidate.id === outfit.accessories)}
                  onDropItem={handleDrop}
                />
              </div>
            </div>
          </section>

          <aside className="looks-panel">
            <div className="panel-heading">
              <span className="eyebrow">Saved looks</span>
              <strong>{savedLooks.length}</strong>
            </div>
            <div className="saved-looks">
              {savedLooks.length ? (
                savedLooks.map((look) => (
                  <button className="saved-look" key={look.id} onClick={() => loadLook(look)} type="button">
                    <span>{look.name}</span>
                    <small>
                      {look.itemIds.length} pieces · {formatDate(look.createdAt)}
                    </small>
                  </button>
                ))
              ) : (
                <div className="empty-panel">
                  <Sparkles size={20} aria-hidden="true" />
                  <span>No looks saved</span>
                </div>
              )}
            </div>
          </aside>
        </div>

        <section className="closet">
          <div className="closet-toolbar">
            <div>
              <span className="eyebrow">Wardrobe</span>
              <h2>{filter === 'all' ? 'All pieces' : categoryById[filter].label}</h2>
            </div>
            <label className="search-box">
              <Search size={18} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                aria-label="Search wardrobe"
              />
            </label>
          </div>

          <div className="wardrobe-grid">
            {filteredItems.length ? (
              filteredItems.map((item) => (
                <PieceCard
                  active={outfit[item.category] === item.id}
                  item={item}
                  key={item.id}
                  onDelete={removeItem}
                  onDragStart={setDraggedItemId}
                  onSelect={selectItem}
                />
              ))
            ) : (
              <div className="empty-closet">
                <Palette size={24} aria-hidden="true" />
                <span>{items.length ? 'No pieces match this view' : 'Your first saved piece will land here'}</span>
              </div>
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

function OutfitSlot({
  categoryId,
  compact = false,
  item,
  onDropItem,
}: {
  categoryId: CategoryId;
  compact?: boolean;
  item?: ClothingItem;
  onDropItem: (categoryId: CategoryId) => void;
}) {
  const category = categoryById[categoryId];
  const Icon = category.icon;

  return (
    <div
      className={compact ? 'outfit-slot compact' : 'outfit-slot'}
      onDragOver={(event) => event.preventDefault()}
      onDrop={() => onDropItem(categoryId)}
    >
      <div className="slot-topline">
        <span>
          <Icon size={16} aria-hidden="true" />
          {category.slot}
        </span>
      </div>
      {item ? (
        <>
          <WardrobeImage alt={item.title} category={item.category} color={item.color} src={item.image} />
          <p>{item.title}</p>
        </>
      ) : (
        <div className="slot-empty">
          <span>{category.label}</span>
        </div>
      )}
    </div>
  );
}

function PieceCard({
  active,
  item,
  onDelete,
  onDragStart,
  onSelect,
}: {
  active: boolean;
  item: ClothingItem;
  onDelete: (itemId: string) => void;
  onDragStart: (itemId: string) => void;
  onSelect: (item: ClothingItem) => void;
}) {
  const Icon = categoryById[item.category].icon;

  return (
    <article
      className={active ? 'piece-card active' : 'piece-card'}
      draggable
      onDragStart={() => onDragStart(item.id)}
    >
      <div className="piece-media">
        <WardrobeImage alt={item.title} category={item.category} color={item.color} src={item.image} />
        <button className="select-chip" onClick={() => onSelect(item)} type="button" aria-label="Add to outfit">
          {active ? <Check size={17} /> : <Plus size={17} />}
        </button>
      </div>
      <div className="piece-body">
        <div>
          <span className="piece-category">
            <Icon size={14} aria-hidden="true" />
            {categoryById[item.category].label}
          </span>
          <h3>{item.title}</h3>
          <p>{item.source}</p>
        </div>
        <div className="piece-actions">
          <a href={item.link} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>
            <ExternalLink size={17} />
          </a>
          <button onClick={() => onDelete(item.id)} type="button" aria-label={`Delete ${item.title}`}>
            <Trash2 size={17} />
          </button>
        </div>
      </div>
    </article>
  );
}

function WardrobeImage({
  alt,
  category,
  color,
  src,
}: {
  alt: string;
  category: CategoryId;
  color: string;
  src: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <img
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      src={failed ? placeholderImage(category, color) : src}
    />
  );
}

function useLocalStorage<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return saved ? (JSON.parse(saved) as T) : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue] as const;
}

function normalizeUrl(rawValue: string) {
  const value = rawValue.trim();
  if (!value) {
    return '';
  }

  try {
    return new URL(value.match(/^https?:\/\//i) ? value : `https://${value}`).href;
  } catch {
    return '';
  }
}

function hostLabel(link: string) {
  try {
    return new URL(link).hostname.replace(/^www\./, '').split('.')[0].replace(/[-_]/g, ' ');
  } catch {
    return 'Saved piece';
  }
}

function cleanTitle(value: string) {
  return value.replace(/\s+/g, ' ').trim() || 'Saved piece';
}

function formatDate(value: number) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(value);
}

function placeholderImage(categoryId: CategoryId, color: string) {
  const category = categoryById[categoryId].label;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000">
      <rect width="800" height="1000" fill="#fbfaf7"/>
      <rect x="70" y="70" width="660" height="860" rx="34" fill="#f0ede6" stroke="#d6d0c4" stroke-width="4"/>
      <circle cx="400" cy="315" r="104" fill="${color}"/>
      <path d="M244 632c28-128 102-206 156-206s128 78 156 206c12 55-31 102-87 102H331c-56 0-99-47-87-102z" fill="${color}" opacity="0.88"/>
      <text x="400" y="850" text-anchor="middle" font-family="Arial, sans-serif" font-size="54" font-weight="700" fill="#262522">${escapeSvgText(category)}</text>
    </svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function escapeSvgText(value: string) {
  return value.replace(/[&<>"']/g, (match) => {
    const replacements: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&apos;',
    };

    return replacements[match];
  });
}

export default App;
