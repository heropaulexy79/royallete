'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { db, storage } from '@/lib/firebase';
import { 
  collection, 
  query, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc,
  setDoc,
  getDocs,
  where
} from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { FoodItem, ProductCategory, CategoryMeta } from '@/types/schema';
import { APPROVED_CATALOGUE } from '@/data/approvedCatalogue';
import { isItemFeatured } from '@/lib/featured';
import { loadMenuCache, saveMenuCache } from '@/lib/menuCache';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  Utensils, 
  X, 
  Sparkles, 
  Search, 
  AlertTriangle,
  Upload,
  Loader2,
  CheckCircle2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ImageIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const CATEGORY_PRESETS: ProductCategory[] = [
  'Shawarma',
  'Pizza',
  'Burger',
  'Chicken & Chips',
  'Food',
  'Drinks',
  'Ice Cream',
  'Snacks'
];

const SAMPLE_PRESET_IMAGES = [
  { label: 'Shawarma', url: 'https://images.unsplash.com/photo-1642962002196-80415d487f3b?q=80&w=800' },
  { label: 'Pizza', url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?q=80&w=800' },
  { label: 'Burger', url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?q=80&w=800' },
  { label: 'Chicken & Chips', url: 'https://images.unsplash.com/photo-1518013034477-2990fa317e23?q=80&w=800' },
  { label: 'Food / Rice', url: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=80&w=800' },
  { label: 'Combo', url: 'https://images.unsplash.com/photo-1544025162-d76694265947?q=80&w=800' },
  { label: 'Drink / Can', url: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?q=80&w=800' },
  { label: 'Ice Cream', url: 'https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?q=80&w=800' },
  { label: 'Snack / Pastry', url: 'https://images.unsplash.com/photo-1621200414838-84423c723707?q=80&w=800' },
];

/**
 * Client-side browser image compressor
 * Scales any camera photo down to max 800px and exports as clean WebP/JPEG (~30-70KB)
 * so it saves smoothly in Firestore without hitting size limits or timeout errors.
 */
function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to parse image'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIMENSION = 800;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_DIMENSION) {
            height = Math.round((height * MAX_DIMENSION) / width);
            width = MAX_DIMENSION;
          }
        } else {
          if (height > MAX_DIMENSION) {
            width = Math.round((width * MAX_DIMENSION) / height);
            height = MAX_DIMENSION;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        // Try WebP first (highest compression ratio), fallback to JPEG
        let dataUrl = canvas.toDataURL('image/webp', 0.82);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        }
        resolve(dataUrl);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function MenuManagement() {
  const [items, setItems] = useState<FoodItem[]>(() => {
    const cached = loadMenuCache();
    if (cached.length > 0) return cached;
    // Instant fallback so dishes display immediately without blank screen or long spinner
    return APPROVED_CATALOGUE.map((item, idx) => ({ id: `seed-${idx}`, ...item } as FoodItem));
  });
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FoodItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ id: string; name: string } | null>(null);

  // Custom Category State
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [dbCategories, setDbCategories] = useState<{ id: string; name: string; image_url?: string; tag?: string; is_deleted?: boolean }[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('deskilz_categories_cache');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (e) {
        console.warn('Admin categories cache read error:', e);
      }
    }
    return [];
  });

  // Delete Category Confirmation State
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [deleteCategoryItems, setDeleteCategoryItems] = useState(false);
  const [deletingCategory, setDeletingCategory] = useState(false);

  // Category Banner Image Modal State
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<{ id: string; name: string; image_url?: string; tag?: string } | null>(null);
  const [categoryImageInput, setCategoryImageInput] = useState('');
  const [categoryTagInput, setCategoryTagInput] = useState('');
  const [savingCategoryMeta, setSavingCategoryMeta] = useState(false);
  const categoryFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingCategoryImg, setUploadingCategoryImg] = useState(false);

  // Image Upload State
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    price: '',
    category: 'Shawarma' as ProductCategory,
    description: '',
    image_url: SAMPLE_PRESET_IMAGES[0].url,
    is_available: true,
    is_featured: false,
  });

  // Listen to menu items and custom categories from Firestore
  useEffect(() => {
    const q = query(collection(db, 'foodItems'));
    const unsub = onSnapshot(q, (snapshot) => {
      if (!snapshot.empty) {
        const docs = snapshot.docs
          .map(doc => ({ id: doc.id, ...doc.data() } as FoodItem))
          .filter(item => !(item as { is_legacy?: boolean }).is_legacy); // Filter out archived legacy items
        setItems(docs);
        saveMenuCache(docs);
      }
      setLoading(false);
    }, (error) => {
      console.warn("Firestore snapshot listener error in admin menu:", error);
      setLoading(false);
    });

    const catQuery = query(collection(db, 'custom_categories'));
    const unsubCats = onSnapshot(catQuery, (snapshot) => {
      const cats = snapshot.docs.map(doc => ({
        id: doc.id,
        name: (doc.data().name as string) || doc.id,
        image_url: doc.data().image_url as string | undefined,
        tag: doc.data().tag as string | undefined,
        is_deleted: doc.data().is_deleted === true,
      })).filter(c => Boolean(c.name));
      setDbCategories(cats);
      try {
        localStorage.setItem('deskilz_categories_cache', JSON.stringify(cats));
      } catch (e) {
        console.warn("Admin categories cache write error:", e);
      }
    }, (err) => {
      console.warn("Category listener error:", err);
    });

    return () => {
      unsub();
      unsubCats();
    };
  }, []);

  const openAddModal = () => {
    setEditingItem(null);
    setIsCustomCategory(false);
    setCustomCategoryInput('');
    setFormData({
      name: '',
      price: '',
      category: 'Shawarma',
      description: '',
      image_url: SAMPLE_PRESET_IMAGES[0].url,
      is_available: true,
      is_featured: false,
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item: FoodItem) => {
    setEditingItem(item);
    const itemCat = item.category || 'Shawarma';
    const isCustom = !CATEGORY_PRESETS.includes(itemCat as ProductCategory);
    setIsCustomCategory(isCustom);
    setCustomCategoryInput(isCustom ? itemCat : '');
    setFormData({
      name: item.name,
      price: item.price.toString(),
      category: (item.category as ProductCategory) || 'Shawarma',
      description: item.description || '',
      image_url: item.image_url || SAMPLE_PRESET_IMAGES[0].url,
      is_available: item.is_available ?? true,
      is_featured: isItemFeatured(item),
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalCategory = isCustomCategory 
      ? customCategoryInput.trim() 
      : formData.category;

    if (!formData.name.trim() || !formData.price) {
      alert('Please fill in product name and price.');
      return;
    }

    if (!finalCategory) {
      alert('Please provide or select a category.');
      return;
    }

    const priceNum = Number(formData.price);
    if (isNaN(priceNum) || priceNum <= 0) {
      alert('Please enter a valid numeric price.');
      return;
    }

    try {
      // Save new category to custom_categories collection so it persists in presets even if empty
      const catSlug = finalCategory.toLowerCase().replace(/[^a-z0-9]/g, '_');
      await setDoc(doc(db, 'custom_categories', catSlug), {
        name: finalCategory,
        is_deleted: false,
        created_at: new Date().toISOString(),
      }, { merge: true });

      if (editingItem) {
        // Optimistically update local items list & cache immediately
        setItems((prev) => {
          const next = prev.map((item) =>
            item.id === editingItem.id
              ? {
                  ...item,
                  name: formData.name.trim(),
                  price: priceNum,
                  category: finalCategory,
                  description: formData.description.trim(),
                  image_url: formData.image_url.trim(),
                  is_available: formData.is_available,
                  is_featured: formData.is_featured,
                }
              : item
          );
          saveMenuCache(next);
          return next;
        });

        setIsModalOpen(false);

        // Update existing item in Firestore
        await updateDoc(doc(db, 'foodItems', editingItem.id), {
          name: formData.name.trim(),
          price: priceNum,
          category: finalCategory,
          description: formData.description.trim(),
          image_url: formData.image_url.trim(),
          is_available: formData.is_available,
          is_featured: formData.is_featured,
          updated_at: new Date().toISOString(),
        });
      } else {
        const newItemData = {
          name: formData.name.trim(),
          price: priceNum,
          category: finalCategory,
          description: formData.description.trim(),
          image_url: formData.image_url.trim(),
          is_available: formData.is_available,
          is_featured: formData.is_featured,
          restaurant_id: 'deskilz',
          created_at: new Date().toISOString(),
        };

        setIsModalOpen(false);

        // Add new item in Firestore
        const docRef = await addDoc(collection(db, 'foodItems'), newItemData);
        setItems((prev) => {
          const next = [{ id: docRef.id, ...newItemData } as FoodItem, ...prev];
          saveMenuCache(next);
          return next;
        });
      }
    } catch (error) {
      console.error('Error saving food product: ', error);
      alert('Failed to save food product. Check Firebase connection.');
    }
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate type
    if (!file.type.startsWith('image/')) {
      alert('Please upload a valid image file (PNG, JPG, WEBP, etc.).');
      return;
    }

    // Validate size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      alert('Image file size should not exceed 10MB.');
      return;
    }

    setUploadingImage(true);
    setUploadProgress(40);

    try {
      // Compress in the browser to an ultra-lightweight WebP/JPEG (~30-70KB)
      // This bypasses Firebase Storage CORS and bucket permission restrictions completely,
      // saving directly and instantly to Firestore without any network errors.
      const compressedDataUrl = await compressImageFile(file);
      setUploadProgress(100);

      setFormData((prev) => ({ ...prev, image_url: compressedDataUrl }));
      setUploadingImage(false);
      setUploadProgress(null);
    } catch (err) {
      console.error('Image compression error:', err);
      alert('Could not process this image file. Please try another image or use an image URL.');
      setUploadingImage(false);
      setUploadProgress(null);
    }
  };

  const toggleAvailability = async (id: string, current: boolean) => {
    const nextVal = !current;
    setItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, is_available: nextVal } : item));
      saveMenuCache(next);
      return next;
    });
    try {
      let targetDocId = id;
      if (id.startsWith('seed-') || id.startsWith('cat-')) {
        const itemObj = items.find((i) => i.id === id);
        if (itemObj) {
          const qSnap = await getDocs(query(collection(db, 'foodItems'), where('name', '==', itemObj.name)));
          if (!qSnap.empty) {
            targetDocId = qSnap.docs[0].id;
          }
        }
      }
      await setDoc(doc(db, 'foodItems', targetDocId), { is_available: nextVal }, { merge: true });
    } catch (err) {
      console.error('Failed to update availability in Firestore:', err);
      try {
        await setDoc(doc(db, 'foodItems', id), { is_available: nextVal }, { merge: true });
      } catch (err2) {
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, is_available: current } : item)));
      }
    }
  };

  const toggleFeatured = async (id: string, current: boolean) => {
    const nextVal = !current;
    setItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, is_featured: nextVal } : item));
      saveMenuCache(next);
      return next;
    });
    try {
      let targetDocId = id;
      if (id.startsWith('seed-') || id.startsWith('cat-')) {
        const itemObj = items.find((i) => i.id === id);
        if (itemObj) {
          const qSnap = await getDocs(query(collection(db, 'foodItems'), where('name', '==', itemObj.name)));
          if (!qSnap.empty) {
            targetDocId = qSnap.docs[0].id;
          }
        }
      }
      await setDoc(doc(db, 'foodItems', targetDocId), { is_featured: nextVal }, { merge: true });
    } catch (err) {
      console.error('Toggle featured error:', err);
      try {
        await setDoc(doc(db, 'foodItems', id), { is_featured: nextVal }, { merge: true });
      } catch (err2) {
        console.error('Final toggle featured error:', err2);
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, is_featured: current } : item)));
        alert('Failed to update featured status. Please check your internet connection.');
      }
    }
  };

  const confirmDelete = async () => {
    if (!deleteConfirmation) return;
    const targetId = deleteConfirmation.id;
    setDeleteConfirmation(null);
    setItems((prev) => {
      const next = prev.filter((item) => item.id !== targetId);
      saveMenuCache(next);
      return next;
    });
    try {
      await deleteDoc(doc(db, 'foodItems', targetId));
    } catch (err) {
      console.error('Delete error:', err);
      alert('Failed to delete item.');
    }
  };

  const moveItemOrder = async (currentItem: FoodItem, direction: 'up' | 'down') => {
    // Get all items in the current item's category sorted
    const categoryItems = items
      .filter((i) => i.category === currentItem.category)
      .sort((a, b) => (a.order_index ?? 9999) - (b.order_index ?? 9999));

    const currentIndex = categoryItems.findIndex((i) => i.id === currentItem.id);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= categoryItems.length) return;

    const targetItem = categoryItems[targetIndex];

    // Swap order indices
    const currentOrder = currentItem.order_index ?? currentIndex;
    const targetOrder = targetItem.order_index ?? targetIndex;

    const newCurrentOrder = targetOrder === currentOrder 
      ? (direction === 'up' ? targetOrder - 1 : targetOrder + 1)
      : targetOrder;

    // Optimistically update local state & cache
    setItems((prev) => {
      const next = prev.map((item) => {
        if (item.id === currentItem.id) return { ...item, order_index: newCurrentOrder };
        if (item.id === targetItem.id) return { ...item, order_index: currentOrder };
        return item;
      });
      saveMenuCache(next);
      return next;
    });

    try {
      await updateDoc(doc(db, 'foodItems', currentItem.id), { order_index: newCurrentOrder });
      await updateDoc(doc(db, 'foodItems', targetItem.id), { order_index: currentOrder });
    } catch (err) {
      console.error('Failed to update order indices:', err);
    }
  };

  // Open Category Banner / Image customizer
  const openCategoryModal = (catName: string) => {
    const slug = catName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const existing = dbCategories.find(c => c.name.toLowerCase() === catName.toLowerCase());
    setEditingCategory({
      id: existing?.id || slug,
      name: catName,
      image_url: existing?.image_url || '',
      tag: existing?.tag || '',
    });
    setCategoryImageInput(existing?.image_url || '');
    setCategoryTagInput(existing?.tag || '');
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategoryMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    setSavingCategoryMeta(true);
    try {
      const slug = editingCategory.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
      await setDoc(doc(db, 'custom_categories', slug), {
        name: editingCategory.name,
        image_url: categoryImageInput.trim(),
        tag: categoryTagInput.trim(),
        updated_at: new Date().toISOString(),
      }, { merge: true });
      setIsCategoryModalOpen(false);
    } catch (err) {
      console.error('Failed to save category image metadata:', err);
      alert('Failed to save category image. Please try again.');
    } finally {
      setSavingCategoryMeta(false);
    }
  };

  const handleCategoryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, WebP).');
      return;
    }

    setUploadingCategoryImg(true);
    try {
      const base64Data = await compressImageFile(file);
      setCategoryImageInput(base64Data);
    } catch (error) {
      console.error('Category image processing failed:', error);
      alert('Could not process this image. Please select a different image.');
    } finally {
      setUploadingCategoryImg(false);
      if (categoryFileInputRef.current) categoryFileInputRef.current.value = '';
    }
  };

  const confirmDeleteCategory = async () => {
    if (!categoryToDelete) return;
    const targetName = categoryToDelete;
    const shouldDeleteItems = deleteCategoryItems;
    setDeletingCategory(true);

    try {
      const slug = targetName.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const matchingDocs = dbCategories.filter(
        (c) => c.name.toLowerCase() === targetName.toLowerCase()
      );
      const isPreset = CATEGORY_PRESETS.some(
        (p) => p.toLowerCase() === targetName.toLowerCase()
      );
      const itemsInCat = items.filter(
        (i) => i.category?.toLowerCase() === targetName.toLowerCase()
      );

      // 1. Optionally delete all menu items in this category
      if (shouldDeleteItems && itemsInCat.length > 0) {
        await Promise.all(
          itemsInCat
            .filter((i) => !i.id.startsWith('seed-') && !i.id.startsWith('cat-'))
            .map((i) => deleteDoc(doc(db, 'foodItems', i.id)))
        );
        setItems((prev) => {
          const next = prev.filter(
            (i) => i.category?.toLowerCase() !== targetName.toLowerCase()
          );
          saveMenuCache(next);
          return next;
        });
      }

      // 2. Remove custom category doc if no preset/items remain, otherwise mark is_deleted: true so it stays hidden everywhere
      const willHaveRemainingItems = !shouldDeleteItems && itemsInCat.length > 0;
      if (!isPreset && !willHaveRemainingItems) {
        const docIdsToDelete = Array.from(
          new Set([slug, ...matchingDocs.map((d) => d.id)])
        );
        await Promise.all(
          docIdsToDelete.map((docId) =>
            deleteDoc(doc(db, 'custom_categories', docId)).catch(() => {})
          )
        );
      } else {
        await setDoc(
          doc(db, 'custom_categories', matchingDocs[0]?.id || slug),
          {
            name: targetName,
            is_deleted: true,
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      }

      if (selectedCategory.toLowerCase() === targetName.toLowerCase()) {
        setSelectedCategory('All');
      }
      setIsCategoryModalOpen(false);
      setCategoryToDelete(null);
      setDeleteCategoryItems(false);
    } catch (err) {
      console.error('Failed to delete category:', err);
      alert('Failed to delete category. Please check your connection and try again.');
    } finally {
      setDeletingCategory(false);
    }
  };

  // Combine preset categories with any existing dynamic categories from items & database, excluding deleted ones
  const deletedCategorySet = new Set(
    dbCategories.filter((c) => c.is_deleted).map((c) => c.name.toLowerCase())
  );
  const allExistingCategories = Array.from(
    new Set([
      ...CATEGORY_PRESETS,
      ...dbCategories.filter((c) => !c.is_deleted).map((c) => c.name),
      ...items.map((item) => item.category).filter(Boolean),
    ])
  ).filter((cat) => !deletedCategorySet.has(cat.toLowerCase()));

  // Filter and sort items by category and order_index
  const filteredItems = items
    .filter(item => {
      const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            item.category.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = 
        selectedCategory === 'All'
          ? true
          : selectedCategory === 'Featured'
            ? isItemFeatured(item)
            : item.category === selectedCategory;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => {
      // First group by category if 'All' is selected
      if (selectedCategory === 'All' && a.category !== b.category) {
        return a.category.localeCompare(b.category);
      }
      return (a.order_index ?? 9999) - (b.order_index ?? 9999);
    });

  const categories = ['All', 'Featured', ...allExistingCategories];

  return (
    <main className="min-h-screen bg-[#faf6f0] pb-28 sm:pb-12 flex flex-col">
      <Navbar />
      
      <div className="max-w-7xl mx-auto px-4 py-6 sm:py-10 w-full flex-1">
        {/* Back Link to Admin Dashboard */}
        <div className="mb-4">
          <Link
            href="/admin"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-stone-600 hover:text-brand-primary bg-white hover:bg-stone-50 border border-[#ede5da] px-3.5 py-2 rounded-xl transition-all shadow-xs group"
          >
            <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
            <span>Back to Admin Dashboard</span>
          </Link>
        </div>

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 sm:mb-8">
          <div>
            <div className="inline-flex items-center gap-2 bg-red-50 text-brand-primary px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-2">
              <Sparkles size={13} /> Déskilz Catalogue Manager
            </div>
            <h1 className="text-2xl sm:text-4xl font-black text-brand-dark">Menu & Food Products</h1>
            <p className="text-[#7a6655] text-sm sm:text-base mt-0.5">
              Live management for all {items.length} items in the approved catalogue.
            </p>
          </div>
          <button 
            onClick={openAddModal}
            className="btn-primary flex items-center gap-2 py-3 px-6 rounded-xl text-sm font-extrabold cursor-pointer"
          >
            <Plus size={18} /> Add Item
          </button>
        </div>

        {/* Search & Category Filter Bar */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-[#ede5da] flex flex-col gap-3 mb-6 sm:mb-8">
          <div className="relative w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#a89080]" size={17} />
            <input 
              type="text" 
              placeholder="Search items by name or category..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#fdf8f3] border border-[#ede5da] rounded-xl pl-11 pr-4 py-2.5 text-sm font-medium focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {categories.map((cat) => (
              <div key={cat} className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 flex-shrink-0 cursor-pointer ${
                    selectedCategory === cat 
                      ? 'bg-brand-primary text-white shadow-sm' 
                      : cat === 'Featured'
                        ? 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200'
                        : 'bg-[#ede5da] text-[#7a6655] hover:bg-[#e0d5c5]'
                  }`}
                >
                  {cat === 'Featured' && (
                    <Sparkles size={13} className={selectedCategory === 'Featured' ? 'text-white fill-white' : 'text-amber-600 fill-amber-500'} />
                  )}
                  <span>
                    {cat === 'Featured'
                      ? `Featured (${items.filter(isItemFeatured).length})`
                      : cat}
                  </span>
                </button>
                {cat !== 'All' && cat !== 'Featured' && (
                  <>
                    <button
                      onClick={() => openCategoryModal(cat)}
                      title={`Change cover picture for "${cat}"`}
                      className="p-1 rounded-lg text-stone-400 hover:text-brand-primary hover:bg-[#fdf8f3] border border-transparent hover:border-[#ede5da] transition-all cursor-pointer"
                    >
                      <ImageIcon size={13} />
                    </button>
                    <button
                      onClick={() => {
                        setCategoryToDelete(cat);
                        setDeleteCategoryItems(false);
                      }}
                      title={`Delete category "${cat}"`}
                      className="p-1 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 transition-all cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Modal: Category Cover Image Customizer */}
        <AnimatePresence>
          {isCategoryModalOpen && editingCategory && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 16 }}
                className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-[#ede5da] overflow-y-auto max-h-[90vh]"
              >
                <div className="flex justify-between items-center mb-6 pb-4 border-b border-[#ede5da]">
                  <div>
                    <h2 className="text-xl font-black text-brand-dark flex items-center gap-2">
                      <ImageIcon className="text-brand-primary" size={20} />
                      Category Cover Image
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Choose the picture displayed on the homepage tile for <strong>{editingCategory.name}</strong>.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsCategoryModalOpen(false)}
                    className="p-2 rounded-xl text-[#a89080] hover:text-brand-dark hover:bg-[#fdf8f3]"
                  >
                    <X size={18} />
                  </button>
                </div>

                <form onSubmit={handleSaveCategoryMeta} className="space-y-5">
                  {/* Category Tagline / Eyebrow */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-brand-dark">Category Subtitle / Tag (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Chicken & Suya, Personal & Sharing..."
                      className="input"
                      value={categoryTagInput}
                      onChange={(e) => setCategoryTagInput(e.target.value)}
                    />
                  </div>

                  {/* Image Upload & URL */}
                  <div className="space-y-2.5">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-bold text-brand-dark">Cover Picture *</label>
                      <button
                        type="button"
                        onClick={() => categoryFileInputRef.current?.click()}
                        disabled={uploadingCategoryImg}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary bg-red-50 hover:bg-red-100/80 px-2.5 py-1 rounded-lg border border-red-200 transition-colors cursor-pointer"
                      >
                        {uploadingCategoryImg ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>Processing...</span>
                          </>
                        ) : (
                          <>
                            <Upload size={13} />
                            <span>Upload from Device</span>
                          </>
                        )}
                      </button>
                    </div>

                    <input
                      ref={categoryFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleCategoryFileUpload}
                    />

                    <input
                      type="url"
                      placeholder="Paste image URL (https://...) or upload above"
                      className="input"
                      value={categoryImageInput}
                      onChange={(e) => setCategoryImageInput(e.target.value)}
                    />

                    {/* Quick-Pick From Existing Dishes in this Category */}
                    {items.filter(i => i.category.toLowerCase() === editingCategory.name.toLowerCase() && i.image_url).length > 0 && (
                      <div className="pt-2">
                        <span className="text-[11px] font-bold text-stone-500 block mb-2">
                          Or select from items in {editingCategory.name}:
                        </span>
                        <div className="grid grid-cols-4 gap-2 max-h-36 overflow-y-auto p-1 bg-stone-50 rounded-xl border border-stone-200">
                          {items
                            .filter(i => i.category.toLowerCase() === editingCategory.name.toLowerCase() && i.image_url)
                            .map((dish) => (
                              <button
                                key={dish.id}
                                type="button"
                                onClick={() => setCategoryImageInput(dish.image_url)}
                                className={`relative rounded-lg overflow-hidden border-2 aspect-square group ${
                                  categoryImageInput === dish.image_url ? 'border-brand-primary ring-2 ring-brand-primary/30' : 'border-transparent'
                                }`}
                              >
                                <img src={dish.image_url} alt={dish.name} className="w-full h-full object-cover" />
                                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[9px] text-white font-bold p-1 text-center transition-opacity">
                                  {dish.name}
                                </span>
                              </button>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* Preview */}
                    {categoryImageInput && (
                      <div className="relative h-36 rounded-2xl overflow-hidden border border-[#ede5da] bg-[#191514] mt-3">
                        <img
                          src={categoryImageInput}
                          alt="Category preview"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#191514]/90 via-[#191514]/30 to-transparent" />
                        <div className="absolute bottom-3 left-3 right-3 text-white">
                          <span className="text-[10px] font-bold text-[#fbbf24] uppercase tracking-wider block">
                            {categoryTagInput || 'Déskilz Special'}
                          </span>
                          <h3 className="text-base font-black leading-tight drop-shadow-sm text-white">
                            {editingCategory.name}
                          </h3>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#ede5da]">
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryToDelete(editingCategory.name);
                        setDeleteCategoryItems(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl font-bold text-red-600 bg-red-50 hover:bg-red-100 text-xs transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} /> Delete Category
                    </button>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setIsCategoryModalOpen(false)}
                        className="px-5 py-2.5 rounded-xl font-bold text-[#7a6655] hover:bg-[#fdf8f3] text-sm cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingCategoryMeta}
                        className="btn-primary py-2.5 px-6 rounded-xl text-sm font-bold shadow-md cursor-pointer disabled:opacity-50"
                      >
                        {savingCategoryMeta ? 'Saving...' : 'Save Category Cover'}
                      </button>
                    </div>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Modal: Confirm Category Deletion */}
        <AnimatePresence>
          {categoryToDelete && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#ede5da] space-y-4"
              >
                <div className="flex items-center gap-3 text-red-600">
                  <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                    <Trash2 size={20} />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-brand-dark">Delete Category</h3>
                    <p className="text-xs text-stone-500">Remove &ldquo;{categoryToDelete}&rdquo; from website &amp; admin</p>
                  </div>
                </div>

                {(() => {
                  const countInCat = items.filter(
                    (i) => i.category?.toLowerCase() === categoryToDelete.toLowerCase()
                  ).length;
                  return (
                    <>
                      <p className="text-sm text-stone-600 leading-relaxed">
                        Are you sure you want to delete the category <strong>&ldquo;{categoryToDelete}&rdquo;</strong>?
                        It will immediately be removed from the Homepage, Menu page, and Admin filter bar.
                      </p>

                      {countInCat > 0 && (
                        <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-red-50/70 border border-red-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deleteCategoryItems}
                            onChange={(e) => setDeleteCategoryItems(e.target.checked)}
                            className="mt-0.5 w-4 h-4 accent-red-600 rounded cursor-pointer"
                          />
                          <span className="text-xs text-red-900 leading-snug">
                            <strong>Also permanently delete the {countInCat} {countInCat === 1 ? 'item' : 'items'}</strong> in this category.
                            <span className="block text-[11px] text-red-700/80 mt-0.5">
                              Leave unchecked to keep the items saved in your database while hiding this category.
                            </span>
                          </span>
                        </label>
                      )}
                    </>
                  );
                })()}

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    disabled={deletingCategory}
                    onClick={() => {
                      setCategoryToDelete(null);
                      setDeleteCategoryItems(false);
                    }}
                    className="px-4 py-2.5 rounded-xl font-bold text-stone-600 hover:bg-stone-100 text-sm cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingCategory}
                    onClick={confirmDeleteCategory}
                    className="px-5 py-2.5 rounded-xl font-bold bg-red-600 hover:bg-red-700 text-white text-sm shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {deletingCategory ? 'Deleting...' : 'Delete Category'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Modal: Add / Edit Product */}
        <AnimatePresence>
          {isModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 16 }}
                className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl border border-[#ede5da] overflow-y-auto max-h-[92vh]"
              >
                <div className="flex justify-between items-center mb-6 pb-4 border-b border-[#ede5da]">
                  <h2 className="text-xl sm:text-2xl font-black text-brand-dark flex items-center gap-2">
                    <Utensils className="text-brand-primary" size={22} />
                    {editingItem ? 'Edit Item' : 'Add New Item'}
                  </h2>
                  <button 
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 rounded-xl text-[#a89080] hover:text-brand-dark hover:bg-[#fdf8f3]"
                    aria-label="Close modal"
                  >
                    <X size={20} />
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    {/* Name */}
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-bold text-brand-dark">Item Name *</label>
                      <input 
                        required
                        type="text" 
                        placeholder="e.g. Double Chicken Suya Special"
                        className="input"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      />
                    </div>

                    {/* Price */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-brand-dark">Price in NGN (₦) *</label>
                      <input 
                        required
                        type="number" 
                        placeholder="3500"
                        className="input"
                        value={formData.price}
                        onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                      />
                    </div>

                    {/* Category */}
                    <div className="space-y-1.5 sm:col-span-1">
                      <div className="flex justify-between items-center">
                        <label className="text-xs font-bold text-brand-dark">Category *</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomCategory(!isCustomCategory);
                            if (!isCustomCategory && !customCategoryInput) {
                              setCustomCategoryInput('');
                            }
                          }}
                          className="text-[11px] font-bold text-brand-primary hover:underline"
                        >
                          {isCustomCategory ? '← Choose Existing' : '+ New Category'}
                        </button>
                      </div>

                      {isCustomCategory ? (
                        <input
                          required
                          type="text"
                          placeholder="Type new category (e.g. Pastries, Mocktails)..."
                          className="input"
                          value={customCategoryInput}
                          onChange={(e) => setCustomCategoryInput(e.target.value)}
                        />
                      ) : (
                        <select 
                          className="input"
                          value={formData.category}
                          onChange={(e) => {
                            if (e.target.value === '__custom__') {
                              setIsCustomCategory(true);
                              setCustomCategoryInput('');
                            } else {
                              setFormData({ ...formData, category: e.target.value as ProductCategory });
                            }
                          }}
                        >
                          {allExistingCategories.map(cat => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                          <option value="__custom__">+ Add New Category...</option>
                        </select>
                      )}
                    </div>

                    {/* Description */}
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-bold text-brand-dark">Description (Optional)</label>
                      <textarea 
                        placeholder="Portion size, ingredients, spices, or accompaniment notes..."
                        className="input h-20 resize-none"
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      />
                    </div>

                    {/* Image Upload & URL with live preview */}
                    <div className="space-y-2.5 sm:col-span-2">
                      <div className="flex justify-between items-center">
                        <label className="text-xs font-bold text-brand-dark">Product Image *</label>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploadingImage}
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary bg-red-50 hover:bg-red-100/80 px-2.5 py-1 rounded-lg border border-red-200 transition-colors cursor-pointer"
                        >
                          {uploadingImage ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              <span>Uploading ({uploadProgress ?? 0}%)...</span>
                            </>
                          ) : (
                            <>
                              <Upload size={13} />
                              <span>Upload from Device</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Hidden file input */}
                      <input 
                        ref={fileInputRef}
                        type="file" 
                        accept="image/*"
                        className="hidden"
                        onChange={handleImageFileUpload}
                      />

                      <div className="flex gap-3 items-center">
                        <div className="w-16 h-16 rounded-xl bg-[#ede5da] overflow-hidden border border-[#d4c9b8] flex-shrink-0 relative group">
                          <img 
                            src={formData.image_url || SAMPLE_PRESET_IMAGES[0].url} 
                            alt="Preview" 
                            className="w-full h-full object-cover" 
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity text-[10px] font-bold"
                          >
                            Change
                          </button>
                        </div>
                        <div className="flex-1 space-y-1">
                          <input 
                            type="text" 
                            placeholder="Image URL or upload a file above..."
                            className="input text-xs"
                            value={formData.image_url}
                            onChange={(e) => setFormData({ ...formData, image_url: e.target.value })}
                          />
                          <p className="text-[11px] text-[#a89080]">
                            Upload an image from your computer/phone, or paste any image link.
                          </p>
                        </div>
                      </div>

                      {/* Quick presets */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] text-[#a89080] font-semibold mr-1">Presets:</span>
                        {SAMPLE_PRESET_IMAGES.map((img) => (
                          <button
                            key={img.label}
                            type="button"
                            onClick={() => setFormData({ ...formData, image_url: img.url })}
                            className={`text-[11px] px-2 py-1 rounded-lg border transition-all ${
                              formData.image_url === img.url
                                ? 'bg-brand-primary text-white border-brand-primary font-bold'
                                : 'bg-[#fdf8f3] border-[#ede5da] text-[#7a6655] hover:bg-[#f0e8dc]'
                            }`}
                          >
                            {img.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Availability & Featured toggles */}
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fdf8f3] border border-[#ede5da]">
                        <div>
                          <p className="font-bold text-brand-dark text-xs">Available for Orders</p>
                          <p className="text-[10px] text-[#a89080]">Can be ordered by customers</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={formData.is_available} 
                            onChange={(e) => setFormData({ ...formData, is_available: e.target.checked })}
                            className="sr-only peer"
                          />
                          <div className="w-10 h-5 bg-[#d4c9b8] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500"></div>
                        </label>
                      </div>

                      <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fdf8f3] border border-[#ede5da]">
                        <div>
                          <p className="font-bold text-brand-dark text-xs">Homepage Featured</p>
                          <p className="text-[10px] text-[#a89080]">Highlight on homepage</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={formData.is_featured} 
                            onChange={(e) => setFormData({ ...formData, is_featured: e.target.checked })}
                            className="sr-only peer"
                          />
                          <div className="w-10 h-5 bg-[#d4c9b8] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#facc15]"></div>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex justify-end gap-3 pt-4 border-t border-[#ede5da]">
                    <button 
                      type="button" 
                      onClick={() => setIsModalOpen(false)} 
                      className="px-5 py-2.5 font-bold text-[#7a6655] hover:bg-[#fdf8f3] rounded-xl text-sm"
                    >
                      Cancel
                    </button>
                    <button 
                      type="submit" 
                      className="btn-primary px-7 py-2.5 rounded-xl text-sm font-extrabold cursor-pointer"
                    >
                      {editingItem ? 'Save Changes' : 'Create Item'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Delete Confirmation Modal */}
        <AnimatePresence>
          {deleteConfirmation && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl"
              >
                <div className="w-14 h-14 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                  <AlertTriangle size={28} />
                </div>
                <h3 className="text-lg font-black text-brand-dark">Confirm Item Deletion</h3>
                <p className="text-[#7a6655] text-xs sm:text-sm">
                  Are you sure you want to remove <strong>{deleteConfirmation.name}</strong> from the Déskilz catalogue?
                </p>
                <div className="flex gap-3 justify-center pt-2">
                  <button
                    onClick={() => setDeleteConfirmation(null)}
                    className="px-5 py-2.5 rounded-xl font-bold text-[#7a6655] hover:bg-[#fdf8f3] text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmDelete}
                    className="px-6 py-2.5 rounded-xl font-bold bg-red-600 hover:bg-red-700 text-white text-sm shadow-md"
                  >
                    Yes, Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Menu Items Grid */}
        {loading ? (
          <div className="py-24 flex flex-col justify-center items-center">
            <div className="animate-spin rounded-full h-10 w-10 border-4 border-brand-primary border-t-transparent mb-3" />
            <p className="text-[#a89080] text-xs font-bold">Loading items from Firestore...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {filteredItems.map((item) => {
              const featured = isItemFeatured(item);
              return (
                <div 
                  key={item.id} 
                  className="card flex flex-col justify-between hover:shadow-md transition-all"
                >
                  <div>
                    <div className="flex gap-3.5 mb-3">
                      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-[#ede5da] flex-shrink-0 relative">
                        <img 
                          src={item.image_url || SAMPLE_PRESET_IMAGES[0].url} 
                          alt={item.name} 
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover" 
                        />
                        {featured && (
                          <div className="absolute top-1 left-1 bg-amber-500 text-white rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider flex items-center gap-0.5 shadow-sm">
                            <Sparkles size={9} className="fill-white" /> Featured
                          </div>
                        )}
                        {!item.is_available && (
                          <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex items-center justify-center text-white text-[10px] font-bold uppercase tracking-wider">
                            Sold Out
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start">
                          <span className="text-[10px] font-bold text-brand-primary uppercase tracking-widest bg-red-50 px-2 py-0.5 rounded">
                            {item.category || 'General'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button 
                              onClick={() => moveItemOrder(item, 'up')}
                              title="Move Up in Menu"
                              className="p-1 text-[#a89080] hover:text-brand-dark hover:bg-[#ede5da] rounded-lg transition-colors cursor-pointer"
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button 
                              onClick={() => moveItemOrder(item, 'down')}
                              title="Move Down in Menu"
                              className="p-1 text-[#a89080] hover:text-brand-dark hover:bg-[#ede5da] rounded-lg transition-colors cursor-pointer"
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button 
                              onClick={() => openEditModal(item)}
                              title="Edit Item"
                              className="p-1.5 text-[#a89080] hover:text-brand-primary hover:bg-red-50 rounded-lg transition-colors"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button 
                              onClick={() => setDeleteConfirmation({ id: item.id, name: item.name })}
                              title="Delete Item"
                              className="p-1.5 text-[#a89080] hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                        <h3 className="font-extrabold text-brand-dark text-sm sm:text-base mt-1 line-clamp-1">{item.name}</h3>
                        <p className="text-brand-primary font-black text-base mt-0.5">₦{item.price.toLocaleString()}</p>
                      </div>
                    </div>

                    {item.description && (
                      <p className="text-xs text-[#7a6655] line-clamp-2 mb-3 bg-[#fdf8f3] p-2.5 rounded-xl border border-[#ede5da]">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#ede5da] flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${item.is_available ? 'bg-emerald-500 animate-pulse' : 'bg-[#c4b8a8]'}`} />
                      <span className={`text-xs font-bold ${item.is_available ? 'text-emerald-600' : 'text-[#a89080]'}`}>
                        {item.is_available ? 'Active in Menu' : 'Sold Out'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button 
                        type="button"
                        onClick={() => toggleFeatured(item.id, featured)}
                        title={featured ? 'Remove from Homepage Featured' : 'Feature on Homepage'}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                          featured 
                            ? 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200' 
                            : 'bg-[#ede5da] text-[#7a6655] hover:bg-amber-50 hover:text-amber-800'
                        }`}
                      >
                        <Sparkles size={12} className={featured ? 'text-amber-600 fill-amber-500' : 'text-[#a89080]'} />
                        <span>{featured ? 'Featured' : 'Feature'}</span>
                      </button>
                      <button 
                        type="button"
                        onClick={() => toggleAvailability(item.id, item.is_available)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          item.is_available 
                            ? 'bg-[#ede5da] text-[#7a6655] hover:bg-[#e0d5c5]' 
                            : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                        }`}
                      >
                        {item.is_available ? 'Mark Sold Out' : 'Mark Active'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredItems.length === 0 && (
              <div className="col-span-full py-16 bg-white rounded-3xl border border-dashed border-[#ede5da] flex flex-col items-center text-center p-8">
                <Utensils size={44} className="text-[#c4b8a8] mb-3" />
                <h3 className="text-base font-bold text-brand-dark mb-1">No items found</h3>
                <p className="text-[#a89080] text-xs mb-5 max-w-sm">
                  {searchQuery ? 'No items match your search.' : 'No items found in this category.'}
                </p>
                <button onClick={openAddModal} className="btn-primary py-2 px-5 text-xs font-bold">
                  <Plus size={15} className="inline mr-1" /> Add New Item
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
