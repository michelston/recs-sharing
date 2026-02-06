import { useState, useEffect, useCallback, useRef } from 'react';
import { APIProvider, Map, AdvancedMarker, InfoWindow } from '@vis.gl/react-google-maps';
import { MapPin, Plus, Search, Heart, Share2, X, Camera, Trash2, Folder, Copy, Check, Loader2, Compass, Pencil, Download } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { motion, AnimatePresence } from 'framer-motion';

const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY;

interface Spot {
  id: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  category: string;
  notes: string;
  photo: string | null;
  placeId: string | null;
  createdAt: string;
}

interface Collection {
  id: string;
  name: string;
  description: string;
  spotIds: string[];
  createdAt: string;
}

const CATEGORIES = [
  { value: 'restaurant', label: '🍽️ Restaurant', color: 'bg-orange-50 text-orange-800 border border-orange-200', markerColor: '#c4604a' },
  { value: 'cafe', label: '☕ Café', color: 'bg-amber-50 text-amber-800 border border-amber-200', markerColor: '#b4873f' },
  { value: 'museum', label: '🎨 Museum', color: 'bg-purple-50 text-purple-800 border border-purple-200', markerColor: '#7c3aed' },
  { value: 'park', label: '🌳 Park/Hiking', color: 'bg-emerald-50 text-emerald-800 border border-emerald-200', markerColor: '#2d4a3e' },
  { value: 'bar', label: '🍸 Bar/Nightlife', color: 'bg-rose-50 text-rose-800 border border-rose-200', markerColor: '#be123c' },
  { value: 'shopping', label: '🛍️ Shopping', color: 'bg-sky-50 text-sky-800 border border-sky-200', markerColor: '#0369a1' },
  { value: 'attraction', label: '🎭 Attraction', color: 'bg-violet-50 text-violet-800 border border-violet-200', markerColor: '#6d28d9' },
  { value: 'other', label: '⭐ Other', color: 'bg-stone-50 text-stone-700 border border-stone-200', markerColor: '#78716c' },
];

const EMPTY_SPOT = {
  name: '',
  address: '',
  latitude: null as number | null,
  longitude: null as number | null,
  category: 'restaurant',
  notes: '',
  photo: null as string | null,
  placeId: null as string | null,
};

// --- Animation variants ---
const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08 } },
};

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] as const } },
};

const modalOverlay = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.15 } },
};

const modalContent = {
  hidden: { opacity: 0, scale: 0.95, y: 10 },
  show: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] as const } },
  exit: { opacity: 0, scale: 0.97, y: 5, transition: { duration: 0.15 } },
};

// --- API helpers ---
async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const response = await fetch(
      `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${GOOGLE_MAPS_KEY}`
    );
    const data = await response.json();
    if (data.results?.length > 0) {
      const { lat, lng } = data.results[0].geometry.location;
      return { lat, lng };
    }
  } catch (error) {
    console.error('Geocoding error:', error);
  }
  return null;
}

async function searchPlaces(query: string): Promise<{ name: string; address: string; lat: number; lng: number }[]> {
  try {
    const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_MAPS_KEY,
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({ textQuery: query }),
    });
    const data = await response.json();
    return (data.places || []).slice(0, 5).map((p: { displayName: { text: string }; formattedAddress: string; location: { latitude: number; longitude: number } }) => ({
      name: p.displayName.text,
      address: p.formattedAddress,
      lat: p.location.latitude,
      lng: p.location.longitude,
    }));
  } catch (error) {
    console.error('Search error:', error);
    return [];
  }
}

function MarkerPin({ color }: { color: string }) {
  return (
    <svg width="28" height="36" viewBox="0 0 32 40" fill={color} style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.25))' }}>
      <path d="M16 0C7.16 0 0 7.16 0 16c0 12 16 24 16 24s16-12 16-24C32 7.16 24.84 0 16 0zm0 22a6 6 0 110-12 6 6 0 010 12z" />
    </svg>
  );
}

export default function App() {
  const [spots, setSpots] = useState<Spot[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [view, setView] = useState<'map' | 'list' | 'collections'>('map');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ name: string; address: string; lat: number; lng: number }[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [shareMode, setShareMode] = useState<{ type: 'spot' | 'collection'; id: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [editingSpotId, setEditingSpotId] = useState<string | null>(null);

  const [newSpot, setNewSpot] = useState({ ...EMPTY_SPOT });
  const [newCollection, setNewCollection] = useState({ name: '', description: '', spotIds: [] as string[] });

  const geocodeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const spotsData = localStorage.getItem('rec-spots');
      const collectionsData = localStorage.getItem('rec-collections');
      if (spotsData) setSpots(JSON.parse(spotsData));
      if (collectionsData) setCollections(JSON.parse(collectionsData));
    } catch {
      console.log('No existing data, starting fresh');
    }
  }, []);

  const saveSpots = (updatedSpots: Spot[]) => {
    setSpots(updatedSpots);
    localStorage.setItem('rec-spots', JSON.stringify(updatedSpots));
  };

  const saveCollections = (updatedCollections: Collection[]) => {
    setCollections(updatedCollections);
    localStorage.setItem('rec-collections', JSON.stringify(updatedCollections));
  };

  const handleAddressChange = useCallback((address: string) => {
    setNewSpot(prev => ({ ...prev, address }));
    if (geocodeTimeout.current) clearTimeout(geocodeTimeout.current);
    if (address.length > 5) {
      geocodeTimeout.current = setTimeout(async () => {
        setIsGeocoding(true);
        const result = await geocodeAddress(address);
        if (result) {
          setNewSpot(prev => ({ ...prev, latitude: result.lat, longitude: result.lng }));
        }
        setIsGeocoding(false);
      }, 800);
    }
  }, []);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    const results = await searchPlaces(searchQuery);
    setSearchResults(results);
    setIsSearching(false);
  };

  const selectSearchResult = (result: { name: string; address: string; lat: number; lng: number }) => {
    setNewSpot({ ...newSpot, name: result.name, address: result.address, latitude: result.lat, longitude: result.lng });
    setSearchResults([]);
    setSearchQuery('');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setNewSpot(prev => ({ ...prev, photo: reader.result as string }));
      reader.readAsDataURL(file);
    }
  };

  const openEditModal = (spot: Spot) => {
    setEditingSpotId(spot.id);
    setNewSpot({ name: spot.name, address: spot.address, latitude: spot.latitude, longitude: spot.longitude, category: spot.category, notes: spot.notes, photo: spot.photo, placeId: spot.placeId });
    setShowAddModal(true);
  };

  const addSpot = async () => {
    if (!newSpot.name || !newSpot.address) { alert('Please provide at least a name and address'); return; }
    let lat = newSpot.latitude;
    let lng = newSpot.longitude;
    if (!lat || !lng) {
      setIsGeocoding(true);
      const result = await geocodeAddress(newSpot.address);
      setIsGeocoding(false);
      if (result) { lat = result.lat; lng = result.lng; }
      else { alert('Could not find coordinates for this address.'); return; }
    }
    if (editingSpotId) {
      saveSpots(spots.map(s => s.id === editingSpotId ? { ...s, ...newSpot, latitude: lat, longitude: lng } : s));
    } else {
      const spot: Spot = { id: Date.now().toString(), ...newSpot, latitude: lat, longitude: lng, createdAt: new Date().toISOString() };
      saveSpots([...spots, spot]);
    }
    setShowAddModal(false);
    setEditingSpotId(null);
    setNewSpot({ ...EMPTY_SPOT });
  };

  const deleteSpot = (spotId: string) => {
    if (confirm('Delete this recommendation?')) {
      saveSpots(spots.filter(s => s.id !== spotId));
      saveCollections(collections.map(col => ({ ...col, spotIds: col.spotIds.filter(id => id !== spotId) })));
      if (selectedSpotId === spotId) setSelectedSpotId(null);
    }
  };

  const createCollection = () => {
    if (!newCollection.name) { alert('Please provide a collection name'); return; }
    const collection: Collection = { id: Date.now().toString(), ...newCollection, createdAt: new Date().toISOString() };
    saveCollections([...collections, collection]);
    setShowCollectionModal(false);
    setNewCollection({ name: '', description: '', spotIds: [] });
  };

  const deleteCollection = (collectionId: string) => {
    if (confirm('Delete this collection?')) saveCollections(collections.filter(c => c.id !== collectionId));
  };

  const getShareableLink = (type: string, id: string) => `${window.location.href.split('?')[0]}?share=${type}:${id}`;
  const copyShareLink = (type: string, id: string) => {
    navigator.clipboard.writeText(getShareableLink(type, id));
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const getCategoryStyle = (category: string) => CATEGORIES.find(c => c.value === category)?.color || CATEGORIES[7].color;
  const getCategoryLabel = (category: string) => CATEGORIES.find(c => c.value === category)?.label || '⭐ Other';
  const getMarkerColor = (category: string) => CATEGORIES.find(c => c.value === category)?.markerColor || '#78716c';

  const exportToPDF = (exportSpots: Spot[], title: string) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 20;
    let y = 25;

    // Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(45, 74, 62); // forest
    doc.text(title, margin, y);
    y += 10;

    // Subtitle
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(85, 85, 85);
    doc.text(`${exportSpots.length} place${exportSpots.length !== 1 ? 's' : ''} · Exported ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`, margin, y);
    y += 12;

    // Divider
    doc.setDrawColor(212, 197, 169); // sand
    doc.setLineWidth(0.5);
    doc.line(margin, y, pageWidth - margin, y);
    y += 10;

    // Spots
    const grouped = CATEGORIES.map(cat => ({
      ...cat,
      spots: exportSpots.filter(s => s.category === cat.value),
    })).filter(g => g.spots.length > 0);

    for (const group of grouped) {
      if (y > 260) { doc.addPage(); y = 25; }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(44, 44, 44);
      doc.text(group.label, margin, y);
      y += 8;

      for (const spot of group.spots) {
        if (y > 265) { doc.addPage(); y = 25; }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(44, 44, 44);
        doc.text(spot.name, margin + 4, y);
        y += 5;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(85, 85, 85);
        doc.text(spot.address, margin + 4, y);
        y += 5;

        if (spot.notes) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(9);
          doc.setTextColor(120, 120, 120);
          const noteLines = doc.splitTextToSize(`"${spot.notes}"`, pageWidth - margin * 2 - 8);
          doc.text(noteLines, margin + 4, y);
          y += noteLines.length * 4.5;
        }
        y += 5;
      }
      y += 4;
    }

    doc.save(`${title.replace(/\s+/g, '-').toLowerCase()}.pdf`);
  };

  const exportToJSON = (exportSpots: Spot[], title: string) => {
    const data = JSON.stringify({ title, exportedAt: new Date().toISOString(), spots: exportSpots }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/\s+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [showExportMenu, setShowExportMenu] = useState(false);

  const filteredSpots = selectedCollection ? spots.filter(s => selectedCollection.spotIds.includes(s.id)) : spots;
  const spotsWithCoords = filteredSpots.filter(s => s.latitude && s.longitude);
  const selectedSpot = selectedSpotId ? spots.find(s => s.id === selectedSpotId) : null;

  const getMapCenter = () => {
    if (spotsWithCoords.length === 0) return { lat: 39.8, lng: -98.5 };
    if (spotsWithCoords.length === 1) return { lat: spotsWithCoords[0].latitude!, lng: spotsWithCoords[0].longitude! };
    const lats = spotsWithCoords.map(s => s.latitude!);
    const lngs = spotsWithCoords.map(s => s.longitude!);
    return { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  };
  const getMapZoom = () => spotsWithCoords.length === 0 ? 4 : spotsWithCoords.length === 1 ? 13 : 10;

  const missingKey = !GOOGLE_MAPS_KEY || GOOGLE_MAPS_KEY === 'your_google_maps_api_key_here';

  // --- Shared input classes ---
  const inputClass = "w-full px-4 py-2.5 bg-white border border-sand rounded-lg focus:ring-2 focus:ring-forest/30 focus:border-forest outline-none transition-all font-body text-charcoal placeholder:text-charcoal-light/50";
  const btnPrimary = "px-5 py-2.5 bg-forest text-cream rounded-lg hover:bg-forest-light active:scale-[0.98] transition-all font-medium tracking-wide";
  const btnSecondary = "px-5 py-2.5 border border-sand text-charcoal rounded-lg hover:bg-cream-dark active:scale-[0.98] transition-all font-medium";

  return (
    <div className="min-h-screen bg-cream">
      {/* Warm radial gradient overlay */}
      <div className="fixed inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse at 20% 0%, rgba(224,122,95,0.06) 0%, transparent 50%), radial-gradient(ellipse at 80% 100%, rgba(45,74,62,0.05) 0%, transparent 50%)'
      }} />

      {/* Header */}
      <motion.header
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.25, 0.46, 0.45, 0.94] as const }}
        className="relative bg-white/80 backdrop-blur-md border-b border-sand-light"
      >
        <div className="max-w-6xl mx-auto px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 bg-forest rounded-xl flex items-center justify-center">
                <Compass className="w-5 h-5 text-cream" />
              </div>
              <div>
                <h1 className="text-2xl font-display font-semibold text-forest-dark tracking-tight">
                  BenjaMiche Map
                </h1>
                <p className="text-sm text-charcoal-light mt-0.5">
                  Your curated guide to the best places
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  className={`${btnSecondary} flex items-center gap-2 text-sm`}
                >
                  <Download className="w-4 h-4" />
                  Export
                </motion.button>
                {showExportMenu && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowExportMenu(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="absolute right-0 top-full mt-2 bg-white rounded-xl shadow-lg border border-sand-light/80 py-2 w-56 z-50"
                    >
                      <button onClick={() => { exportToPDF(spots, 'BenjaMiche Map'); setShowExportMenu(false); }}
                        className="w-full text-left px-4 py-2.5 text-sm text-charcoal hover:bg-cream transition-colors">
                        📄 Export All as PDF
                      </button>
                      <button onClick={() => { exportToJSON(spots, 'BenjaMiche Map'); setShowExportMenu(false); }}
                        className="w-full text-left px-4 py-2.5 text-sm text-charcoal hover:bg-cream transition-colors">
                        💾 Export All as JSON
                      </button>
                      {selectedCollection && (
                        <>
                          <div className="border-t border-sand-light my-1" />
                          <button onClick={() => { exportToPDF(spots.filter(s => selectedCollection.spotIds.includes(s.id)), selectedCollection.name); setShowExportMenu(false); }}
                            className="w-full text-left px-4 py-2.5 text-sm text-charcoal hover:bg-cream transition-colors">
                            📄 Export "{selectedCollection.name}" as PDF
                          </button>
                          <button onClick={() => { exportToJSON(spots.filter(s => selectedCollection.spotIds.includes(s.id)), selectedCollection.name); setShowExportMenu(false); }}
                            className="w-full text-left px-4 py-2.5 text-sm text-charcoal hover:bg-cream transition-colors">
                            💾 Export "{selectedCollection.name}" as JSON
                          </button>
                        </>
                      )}
                    </motion.div>
                  </>
                )}
              </div>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setShowAddModal(true)}
                className={`${btnPrimary} flex items-center gap-2`}
              >
                <Plus className="w-4 h-4" />
                Add Place
              </motion.button>
            </div>
          </div>

          {/* Navigation tabs */}
          <div className="flex gap-1 mt-5 bg-cream-dark/60 p-1 rounded-xl w-fit">
            {(['map', 'list', 'collections'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => { setView(tab); if (tab !== 'collections') setSelectedCollection(null); }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  view === tab
                    ? 'bg-white text-forest shadow-sm'
                    : 'text-charcoal-light hover:text-charcoal'
                }`}
              >
                {tab === 'map' ? 'Map' : tab === 'list' ? 'List' : `Collections (${collections.length})`}
              </button>
            ))}
          </div>

          {selectedCollection && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mt-3 flex items-center gap-2">
              <span className="text-sm text-charcoal-light">Viewing:</span>
              <span className="text-sm font-medium text-forest bg-forest/5 px-3 py-1 rounded-full border border-forest/10">
                {selectedCollection.name}
              </span>
              <button onClick={() => setSelectedCollection(null)} className="text-charcoal-light hover:text-coral transition-colors">
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </div>
      </motion.header>

      {/* Main Content */}
      <main className="relative max-w-6xl mx-auto px-6 py-8">
        <AnimatePresence mode="wait">
          {/* ---- MAP VIEW ---- */}
          {view === 'map' && (
            <motion.div key="map" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}
              className="bg-white rounded-2xl shadow-sm border border-sand-light/80 overflow-hidden"
            >
              {missingKey ? (
                <div className="text-center py-20 px-6">
                  <div className="w-16 h-16 bg-parchment rounded-2xl flex items-center justify-center mx-auto mb-5">
                    <MapPin className="w-8 h-8 text-forest" />
                  </div>
                  <h3 className="text-xl font-display font-semibold text-charcoal mb-2">Google Maps API Key Required</h3>
                  <p className="text-charcoal-light mb-5 max-w-sm mx-auto text-sm leading-relaxed">
                    Add your API key to a <code className="bg-parchment px-1.5 py-0.5 rounded text-xs font-mono text-forest">.env</code> file in the project root:
                  </p>
                  <div className="bg-forest-dark text-emerald-300 p-4 rounded-xl text-left max-w-sm mx-auto font-mono text-sm">
                    VITE_GOOGLE_MAPS_KEY=AIza...
                  </div>
                  <p className="text-xs text-charcoal-light/60 mt-4">
                    Get a key at{' '}
                    <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="text-coral underline underline-offset-2">
                      console.cloud.google.com
                    </a>
                  </p>
                </div>
              ) : (
                <APIProvider apiKey={GOOGLE_MAPS_KEY}>
                  <div className="h-[600px] relative">
                    <Map defaultCenter={getMapCenter()} defaultZoom={getMapZoom()} mapId="recommendations-map"
                      gestureHandling="greedy" disableDefaultUI={false} style={{ width: '100%', height: '100%' }}>
                      {spotsWithCoords.map(spot => (
                        <AdvancedMarker key={spot.id} position={{ lat: spot.latitude!, lng: spot.longitude! }}
                          onClick={() => setSelectedSpotId(spot.id)} title={spot.name}>
                          <MarkerPin color={getMarkerColor(spot.category)} />
                        </AdvancedMarker>
                      ))}
                      {selectedSpot && selectedSpot.latitude && selectedSpot.longitude && (
                        <InfoWindow position={{ lat: selectedSpot.latitude, lng: selectedSpot.longitude }}
                          onCloseClick={() => setSelectedSpotId(null)} pixelOffset={[0, -36]}>
                          <div className="max-w-xs font-body">
                            {selectedSpot.photo && (
                              <img src={selectedSpot.photo} alt={selectedSpot.name} className="w-full h-28 object-cover rounded-lg mb-2" />
                            )}
                            <h3 className="font-display font-semibold text-base">{selectedSpot.name}</h3>
                            <span className={`text-[11px] px-2 py-0.5 rounded-full ${getCategoryStyle(selectedSpot.category)} inline-block mt-1`}>
                              {getCategoryLabel(selectedSpot.category)}
                            </span>
                            <p className="text-xs text-gray-500 mt-1.5">{selectedSpot.address}</p>
                            {selectedSpot.notes && (
                              <p className="text-xs mt-1.5 italic text-gray-600 border-l-2 border-coral/40 pl-2">"{selectedSpot.notes}"</p>
                            )}
                            <div className="flex gap-1.5 mt-2.5">
                              <button onClick={() => setShareMode({ type: 'spot', id: selectedSpot.id })}
                                className="flex-1 flex items-center justify-center gap-1 px-2 py-1 text-xs bg-forest/5 text-forest rounded hover:bg-forest/10 transition-colors">
                                <Share2 className="w-3 h-3" /> Share
                              </button>
                              <button onClick={() => deleteSpot(selectedSpot.id)}
                                className="px-2 py-1 text-xs bg-red-50 text-red-600 rounded hover:bg-red-100 transition-colors">
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </InfoWindow>
                      )}
                    </Map>
                    <div className="absolute top-4 left-4 bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-lg shadow-sm border border-sand-light/50 text-sm text-charcoal z-10">
                      <span className="font-medium text-forest">{spotsWithCoords.length}</span> location{spotsWithCoords.length !== 1 ? 's' : ''}
                    </div>
                  </div>
                </APIProvider>
              )}
            </motion.div>
          )}

          {/* ---- LIST VIEW ---- */}
          {view === 'list' && (
            <motion.div key="list" variants={stagger} initial="hidden" animate="show" exit={{ opacity: 0 }} className="space-y-4">
              {filteredSpots.length === 0 ? (
                <motion.div variants={fadeUp} className="bg-white rounded-2xl shadow-sm border border-sand-light/80 p-16 text-center">
                  <Heart className="w-12 h-12 text-sand mx-auto mb-4" />
                  <h3 className="text-xl font-display font-semibold text-charcoal mb-1">No recommendations yet</h3>
                  <p className="text-charcoal-light text-sm">Start adding your favorite places!</p>
                </motion.div>
              ) : (
                filteredSpots.map(spot => (
                  <motion.div key={spot.id} variants={fadeUp}
                    className="bg-white rounded-2xl shadow-sm border border-sand-light/80 overflow-hidden hover:shadow-md hover:border-sand transition-all group"
                  >
                    <div className="flex flex-col md:flex-row">
                      {spot.photo && (
                        <div className="md:w-52 h-48 md:h-auto overflow-hidden">
                          <img src={spot.photo} alt={spot.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        </div>
                      )}
                      <div className="flex-1 p-6">
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <h3 className="text-xl font-display font-semibold text-charcoal tracking-tight">{spot.name}</h3>
                            <span className={`text-xs px-2.5 py-1 rounded-full ${getCategoryStyle(spot.category)} inline-block mt-2`}>
                              {getCategoryLabel(spot.category)}
                            </span>
                          </div>
                          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => openEditModal(spot)}
                              className="p-2 text-forest hover:bg-forest/5 rounded-lg transition-colors" title="Edit">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => { if (spot.latitude && spot.longitude) { setSelectedSpotId(spot.id); setView('map'); } }}
                              className="p-2 text-forest hover:bg-forest/5 rounded-lg transition-colors" title="Show on map">
                              <MapPin className="w-4 h-4" />
                            </button>
                            <button onClick={() => setShareMode({ type: 'spot', id: spot.id })}
                              className="p-2 text-forest hover:bg-forest/5 rounded-lg transition-colors">
                              <Share2 className="w-4 h-4" />
                            </button>
                            <button onClick={() => deleteSpot(spot.id)}
                              className="p-2 text-coral-dark hover:bg-coral/5 rounded-lg transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <p className="text-charcoal-light text-sm flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-sand" />
                          {spot.address}
                        </p>
                        {spot.notes && (
                          <div className="mt-3 bg-cream/60 border-l-3 border-coral/40 pl-4 py-2.5 pr-3 rounded-r-lg">
                            <p className="text-sm text-charcoal italic leading-relaxed">"{spot.notes}"</p>
                          </div>
                        )}
                        <div className="mt-3 flex items-center gap-3">
                          <p className="text-xs text-charcoal-light/60">
                            Added {new Date(spot.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </p>
                          {spot.latitude && spot.longitude && (
                            <p className="text-xs text-charcoal-light/40 font-mono">
                              {spot.latitude.toFixed(4)}, {spot.longitude.toFixed(4)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </motion.div>
          )}

          {/* ---- COLLECTIONS VIEW ---- */}
          {view === 'collections' && (
            <motion.div key="collections" variants={stagger} initial="hidden" animate="show" exit={{ opacity: 0 }}>
              <motion.div variants={fadeUp} className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-display font-semibold text-charcoal tracking-tight">My Collections</h2>
                <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }}
                  onClick={() => setShowCollectionModal(true)} className={`${btnPrimary} flex items-center gap-2 text-sm`}>
                  <Plus className="w-4 h-4" /> New Collection
                </motion.button>
              </motion.div>

              {collections.length === 0 ? (
                <motion.div variants={fadeUp} className="bg-white rounded-2xl shadow-sm border border-sand-light/80 p-16 text-center">
                  <Folder className="w-12 h-12 text-sand mx-auto mb-4" />
                  <h3 className="text-xl font-display font-semibold text-charcoal mb-1">No collections yet</h3>
                  <p className="text-charcoal-light text-sm">Create collections to organize your recommendations</p>
                </motion.div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {collections.map(collection => (
                    <motion.div key={collection.id} variants={fadeUp}
                      className="bg-white rounded-2xl shadow-sm border border-sand-light/80 p-6 hover:shadow-md hover:border-sand transition-all group"
                    >
                      <div className="flex justify-between items-start mb-3">
                        <div>
                          <h3 className="text-lg font-display font-semibold text-charcoal">{collection.name}</h3>
                          {collection.description && <p className="text-charcoal-light text-sm mt-1">{collection.description}</p>}
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => setShareMode({ type: 'collection', id: collection.id })}
                            className="p-2 text-forest hover:bg-forest/5 rounded-lg transition-colors">
                            <Share2 className="w-4 h-4" />
                          </button>
                          <button onClick={() => deleteCollection(collection.id)}
                            className="p-2 text-coral-dark hover:bg-coral/5 rounded-lg transition-colors">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="mb-4">
                        <div className="flex items-center gap-2 text-sm text-charcoal-light mb-2">
                          <MapPin className="w-3.5 h-3.5 text-sand" />
                          {collection.spotIds.length} place{collection.spotIds.length !== 1 ? 's' : ''}
                        </div>
                        {collection.spotIds.length > 0 && (
                          <div className="space-y-1 pl-5.5">
                            {collection.spotIds.slice(0, 4).map(spotId => {
                              const spot = spots.find(s => s.id === spotId);
                              if (!spot) return null;
                              return (
                                <div key={spotId} className="flex items-center gap-2 text-sm">
                                  <span className="text-charcoal">{spot.name}</span>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${getCategoryStyle(spot.category)}`}>
                                    {getCategoryLabel(spot.category)}
                                  </span>
                                </div>
                              );
                            })}
                            {collection.spotIds.length > 4 && (
                              <p className="text-xs text-charcoal-light">+{collection.spotIds.length - 4} more</p>
                            )}
                          </div>
                        )}
                      </div>
                      <button onClick={() => { setSelectedCollection(collection); setView('list'); }}
                        className="w-full px-4 py-2 text-sm bg-cream text-forest font-medium rounded-lg hover:bg-cream-dark transition-colors">
                        View Collection
                      </button>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* ---- ADD SPOT MODAL ---- */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div variants={modalOverlay} initial="hidden" animate="show" exit="exit"
            className="fixed inset-0 bg-charcoal/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
            onClick={() => { setShowAddModal(false); setEditingSpotId(null); setSearchResults([]); setSearchQuery(''); }}
          >
            <motion.div variants={modalContent} onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-sand-light/50"
            >
              <div className="p-7">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl font-display font-semibold text-charcoal">{editingSpotId ? 'Edit Place' : 'Add New Place'}</h2>
                  <button onClick={() => { setShowAddModal(false); setEditingSpotId(null); setSearchResults([]); setSearchQuery(''); }}
                    className="p-2 hover:bg-cream-dark rounded-lg transition-colors text-charcoal-light">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Search */}
                <div className="mb-6">
                  <label className="block text-sm font-medium text-charcoal mb-2">Search for a place</label>
                  <div className="flex gap-2">
                    <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                      placeholder="e.g., Blue Bottle Coffee San Francisco" className={inputClass} />
                    <motion.button whileTap={{ scale: 0.95 }} onClick={handleSearch} disabled={isSearching}
                      className="px-4 py-2.5 bg-forest text-cream rounded-lg hover:bg-forest-light transition-colors disabled:bg-sand">
                      {isSearching ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
                    </motion.button>
                  </div>
                  {searchResults.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {searchResults.map((result, idx) => (
                        <motion.button key={idx} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: idx * 0.05 }} onClick={() => selectSearchResult(result)}
                          className="w-full text-left p-3 border border-sand-light rounded-lg hover:bg-cream hover:border-forest/30 transition-all">
                          <div className="font-medium text-charcoal text-sm">{result.name}</div>
                          <div className="text-xs text-charcoal-light mt-0.5">{result.address}</div>
                        </motion.button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-sand-light pt-6 mb-6">
                  <p className="text-xs text-charcoal-light uppercase tracking-widest font-medium">Or enter manually</p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Name *</label>
                    <input type="text" value={newSpot.name} onChange={(e) => setNewSpot({ ...newSpot, name: e.target.value })}
                      placeholder="e.g., Blue Bottle Coffee" className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Address *</label>
                    <div className="relative">
                      <input type="text" value={newSpot.address} onChange={(e) => handleAddressChange(e.target.value)}
                        placeholder="e.g., 66 Mint St, San Francisco, CA" className={inputClass} />
                      {isGeocoding && <div className="absolute right-3 top-1/2 -translate-y-1/2"><Loader2 className="w-4 h-4 animate-spin text-forest" /></div>}
                    </div>
                    {newSpot.latitude && newSpot.longitude && (
                      <p className="text-xs text-forest mt-1 flex items-center gap-1">
                        <Check className="w-3 h-3" /> Coordinates found: {newSpot.latitude.toFixed(4)}, {newSpot.longitude.toFixed(4)}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Category</label>
                    <select value={newSpot.category} onChange={(e) => setNewSpot({ ...newSpot, category: e.target.value })} className={inputClass}>
                      {CATEGORIES.map(cat => <option key={cat.value} value={cat.value}>{cat.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Your Notes</label>
                    <textarea value={newSpot.notes} onChange={(e) => setNewSpot({ ...newSpot, notes: e.target.value })}
                      placeholder="Why do you recommend this place?" rows={3} className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Photo</label>
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 px-4 py-2.5 bg-cream text-charcoal rounded-lg hover:bg-cream-dark cursor-pointer transition-colors text-sm">
                        <Camera className="w-4 h-4" /> Choose Photo
                        <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                      </label>
                      {newSpot.photo && <img src={newSpot.photo} alt="Preview" className="w-16 h-16 rounded-lg object-cover border border-sand-light" />}
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 mt-7">
                  <button onClick={() => { setShowAddModal(false); setEditingSpotId(null); setSearchResults([]); setSearchQuery(''); }} className={`flex-1 ${btnSecondary}`}>
                    Cancel
                  </button>
                  <motion.button whileTap={{ scale: 0.97 }} onClick={addSpot} disabled={isGeocoding}
                    className={`flex-1 ${btnPrimary} disabled:bg-sand disabled:text-charcoal-light flex items-center justify-center gap-2`}>
                    {isGeocoding ? <><Loader2 className="w-4 h-4 animate-spin" /> Geocoding...</> : editingSpotId ? 'Save Changes' : 'Add Place'}
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---- COLLECTION MODAL ---- */}
      <AnimatePresence>
        {showCollectionModal && (
          <motion.div variants={modalOverlay} initial="hidden" animate="show" exit="exit"
            className="fixed inset-0 bg-charcoal/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
            onClick={() => setShowCollectionModal(false)}
          >
            <motion.div variants={modalContent} onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-sand-light/50"
            >
              <div className="p-7">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl font-display font-semibold text-charcoal">Create Collection</h2>
                  <button onClick={() => setShowCollectionModal(false)}
                    className="p-2 hover:bg-cream-dark rounded-lg transition-colors text-charcoal-light">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Collection Name *</label>
                    <input type="text" value={newCollection.name} onChange={(e) => setNewCollection({ ...newCollection, name: e.target.value })}
                      placeholder="e.g., Paris 2024 Favorites" className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-charcoal mb-1.5">Description</label>
                    <textarea value={newCollection.description} onChange={(e) => setNewCollection({ ...newCollection, description: e.target.value })}
                      placeholder="What's this collection about?" rows={2} className={inputClass} />
                  </div>
                  {spots.length > 0 && (
                    <div>
                      <label className="block text-sm font-medium text-charcoal mb-1.5">Add Places</label>
                      <div className="space-y-1 max-h-60 overflow-y-auto border border-sand-light rounded-lg p-2">
                        {spots.map(spot => (
                          <label key={spot.id} className="flex items-center gap-3 p-2 hover:bg-cream rounded-lg cursor-pointer transition-colors">
                            <input type="checkbox" checked={newCollection.spotIds.includes(spot.id)}
                              onChange={(e) => {
                                setNewCollection({
                                  ...newCollection,
                                  spotIds: e.target.checked
                                    ? [...newCollection.spotIds, spot.id]
                                    : newCollection.spotIds.filter(id => id !== spot.id)
                                });
                              }}
                              className="rounded border-sand text-forest focus:ring-forest/30" />
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium text-charcoal truncate">{spot.name}</div>
                              <div className="text-xs text-charcoal-light truncate">{spot.address}</div>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex gap-3 mt-7">
                  <button onClick={() => setShowCollectionModal(false)} className={`flex-1 ${btnSecondary}`}>Cancel</button>
                  <motion.button whileTap={{ scale: 0.97 }} onClick={createCollection} className={`flex-1 ${btnPrimary}`}>
                    Create Collection
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---- SHARE MODAL ---- */}
      <AnimatePresence>
        {shareMode && (
          <motion.div variants={modalOverlay} initial="hidden" animate="show" exit="exit"
            className="fixed inset-0 bg-charcoal/40 backdrop-blur-sm flex items-center justify-center p-4 z-50"
            onClick={() => setShareMode(null)}
          >
            <motion.div variants={modalContent} onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl max-w-sm w-full border border-sand-light/50"
            >
              <div className="p-7 text-center">
                <div className="w-14 h-14 bg-forest/5 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Share2 className="w-6 h-6 text-forest" />
                </div>
                <h2 className="text-lg font-display font-semibold text-charcoal mb-1">Share</h2>
                <p className="text-sm text-charcoal-light mb-5">
                  Share this {shareMode.type === 'spot' ? 'recommendation' : 'collection'}
                </p>
                <div className="bg-cream p-3 rounded-lg mb-4">
                  <p className="text-xs text-charcoal-light break-all font-mono">{getShareableLink(shareMode.type, shareMode.id)}</p>
                </div>
                <motion.button whileTap={{ scale: 0.97 }} onClick={() => copyShareLink(shareMode.type, shareMode.id)}
                  className={`w-full ${btnPrimary} flex items-center justify-center gap-2`}>
                  {copiedLink ? <><Check className="w-4 h-4" /> Copied!</> : <><Copy className="w-4 h-4" /> Copy Link</>}
                </motion.button>
                <button onClick={() => setShareMode(null)} className="mt-3 text-sm text-charcoal-light hover:text-charcoal transition-colors">
                  Done
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
