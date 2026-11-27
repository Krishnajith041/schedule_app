import { useState, useRef } from 'react';
import { ChevronDown, ChevronUp, Pencil, Trash2, Plus, GripVertical } from 'lucide-react';
import { GlassCard } from './GlassCard';
import { Button3D } from './Button3D';
import { FoodItemForm } from './FoodItemForm';
import { formatINR } from '../lib/currency';
import type { FoodCategory, FoodItem } from '../types';

const VISIBLE_ITEMS = 5;
const ITEM_HEIGHT_PX = 56; // approx height per item row

interface CategorySectionProps {
  category: FoodCategory;
  items: FoodItem[];
  allCategories: FoodCategory[];
  onEditCategory:   (cat: FoodCategory) => void;
  onDeleteCategory: (id: string) => void;
  onAddItem:        (data: Omit<FoodItem, 'id' | 'createdAt'>) => void;
  onEditItem:       (item: FoodItem) => void;
  onDeleteItem:     (id: string) => void;
  onReorderItems:   (categoryId: string, orderedIds: string[]) => void;
  readOnly?: boolean;
  isFiltered?: boolean;
}

export function CategorySection({
  category,
  items,
  allCategories,
  onEditCategory,
  onDeleteCategory,
  onAddItem,
  onEditItem,
  onDeleteItem,
  onReorderItems,
  readOnly = false,
  isFiltered = false,
}: CategorySectionProps) {
  const [expanded, setExpanded]       = useState(true);
  const [prevIsFiltered, setPrevIsFiltered] = useState(isFiltered);
  if (isFiltered !== prevIsFiltered) {
    setPrevIsFiltered(isFiltered);
    if (isFiltered) {
      setExpanded(true);
    }
  }
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingItem, setEditingItem] = useState<FoodItem | null>(null);

  // Drag & drop state
  const dragIndex   = useRef<number | null>(null);
  const dragOverIdx = useRef<number | null>(null);
  const [dragging,  setDragging]  = useState<number | null>(null);
  const [dragOver,  setDragOver]  = useState<number | null>(null);

  function handleAddItem(data: Omit<FoodItem, 'id' | 'createdAt'>) {
    onAddItem(data);
    setShowAddForm(false);
  }

  function handleEditItem(data: Omit<FoodItem, 'id' | 'createdAt'>) {
    if (!editingItem) return;
    onEditItem({ ...editingItem, ...data });
    setEditingItem(null);
  }

  // ── Drag handlers ──────────────────────────────────────────────────────────
  function onDragStart(index: number) {
    dragIndex.current = index;
    setDragging(index);
  }

  function onDragEnter(index: number) {
    dragOverIdx.current = index;
    setDragOver(index);
  }

  function onDragEnd() {
    const from = dragIndex.current;
    const to   = dragOverIdx.current;
    if (!isFiltered && from !== null && to !== null && from !== to) {
      const reordered = [...items];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(to, 0, moved);
      onReorderItems(category.id, reordered.map(i => i.id));
    }
    dragIndex.current   = null;
    dragOverIdx.current = null;
    setDragging(null);
    setDragOver(null);
  }

  return (
    <GlassCard className="overflow-hidden animate-fade-in-up">
      {/* Category header */}
      <div className="flex items-center gap-2 p-4">
        <button
          onClick={() => setExpanded(v => !v)}
          className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${category.name}`}
        >
          <span className="font-display font-semibold text-white truncate">{category.name}</span>
          <span className="text-xs text-white/40 flex-shrink-0">({items.length})</span>
          {expanded
            ? <ChevronUp size={16} className="text-white/40 flex-shrink-0 ml-auto" />
            : <ChevronDown size={16} className="text-white/40 flex-shrink-0 ml-auto" />
          }
        </button>

        {/* Category actions (Admin only) */}
        {!readOnly && (
          <>
            <button
              onClick={() => onEditCategory(category)}
              className="btn-3d btn-icon btn-secondary"
              aria-label={`Edit ${category.name}`}
              style={{ minWidth: 36, minHeight: 36, padding: '6px' }}
            >
              <Pencil size={14} />
            </button>
            <button
              onClick={() => onDeleteCategory(category.id)}
              className="btn-3d btn-icon btn-danger"
              aria-label={`Delete ${category.name}`}
              style={{ minWidth: 36, minHeight: 36, padding: '6px' }}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>

      {expanded && (
        <div className="border-t border-white/8">
          {/* Scrollable items container — fixed height for 5 items */}
          {items.length > 0 && (
            <div
              style={{
                maxHeight: `${VISIBLE_ITEMS * ITEM_HEIGHT_PX}px`,
                overflowY: items.length > VISIBLE_ITEMS ? 'auto' : 'visible',
              }}
              className="overflow-x-hidden"
            >
              {items.map((item, index) => (
                <div key={item.id}>
                  {!readOnly && editingItem?.id === item.id ? (
                    <div className="p-4 border-b border-white/8">
                      <FoodItemForm
                        initialValues={item}
                        categories={allCategories}
                        onSave={handleEditItem}
                        onCancel={() => setEditingItem(null)}
                        isEditing
                      />
                    </div>
                  ) : (
                    <div
                      className={[
                        'flex items-center gap-2 px-3 py-3 border-b border-white/5 last:border-0 transition-all duration-150',
                        dragging === index ? 'opacity-40 scale-[0.98] bg-violet-500/10' : '',
                        dragOver === index && dragging !== index
                          ? 'bg-violet-500/15 border-t-2 border-violet-400'
                          : '',
                      ].join(' ')}
                      draggable={!readOnly && !isFiltered}
                      onDragStart={() => !readOnly && !isFiltered && onDragStart(index)}
                      onDragEnter={() => !readOnly && !isFiltered && onDragEnter(index)}
                      onDragEnd={() => !readOnly && !isFiltered && onDragEnd()}
                      onDragOver={e => e.preventDefault()}
                    >
                      {/* Drag handle (admin only, disabled while filtering) */}
                      {!readOnly && !isFiltered && (
                        <div
                          className="cursor-grab active:cursor-grabbing text-white/20 hover:text-white/50 transition-colors flex-shrink-0 touch-none"
                          aria-hidden="true"
                        >
                          <GripVertical size={15} />
                        </div>
                      )}

                      {/* Item info */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white/90 truncate">{item.name}</p>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="text-xs text-violet-300 font-semibold">
                            {formatINR(item.pricePerUnit)}
                          </span>
                          {item.defaultQuantity > 1 && (
                            <span className="text-xs text-white/40">
                              for {item.defaultQuantity} units
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Edit / Delete (admin only) */}
                      {!readOnly && (
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => setEditingItem(item)}
                            className="btn-3d btn-icon btn-secondary flex-shrink-0"
                            aria-label={`Edit ${item.name}`}
                            style={{ minWidth: 32, minHeight: 32, padding: '5px' }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            onClick={() => onDeleteItem(item.id)}
                            className="btn-3d btn-icon btn-danger flex-shrink-0"
                            aria-label={`Delete ${item.name}`}
                            style={{ minWidth: 32, minHeight: 32, padding: '5px' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Empty state */}
          {items.length === 0 && !showAddForm && (
            <p className="text-white/30 text-sm text-center py-4">No items yet</p>
          )}

          {/* Admin hint when items > 5 */}
          {items.length > VISIBLE_ITEMS && (
            <div className="text-center text-xs text-white/30 py-1 border-t border-white/5">
              Scroll to see all {items.length} items
            </div>
          )}

          {/* Add item form or button (Admin only) */}
          {!readOnly && (
            <>
              {showAddForm ? (
                <div className="p-4 border-t border-white/8">
                  <FoodItemForm
                    initialValues={{ categoryId: category.id }}
                    categories={allCategories}
                    onSave={handleAddItem}
                    onCancel={() => setShowAddForm(false)}
                  />
                </div>
              ) : (
                <div className="p-3 border-t border-white/5">
                  <Button3D
                    variant="secondary"
                    onClick={() => setShowAddForm(true)}
                    className="w-full text-xs"
                    style={{ minHeight: 38 }}
                  >
                    <Plus size={14} /> Add Item to {category.name}
                  </Button3D>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </GlassCard>
  );
}
