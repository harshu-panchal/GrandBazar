import AccountLayout from '../components/layout/AccountLayout';
import { useSearchParams } from 'react-router-dom';
import { Plus, Home, Briefcase, MapPin, Trash2, Edit2, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { customerApi } from '../services/customerApi';
import { useLocation } from '../context/LocationContext';
import MapPicker from '@shared/components/MapPicker';
import AddressAutocompleteInput from '@shared/components/AddressAutocompleteInput';

/** Maps known technical error shapes (Mongo validation, duplicate-key, etc.) to plain-language copy. */
function friendlyAddressErrorMessage(err) {
    const raw = err?.response?.data?.message || err?.message || '';
    if (!raw) return 'Failed to save address. Please try again.';
    if (/E11000|duplicate key/i.test(raw)) {
        return 'That address is already saved.';
    }
    if (/ValidationError|Cast to|validation failed/i.test(raw)) {
        return "We couldn't verify that address — please check the details and try again.";
    }
    return raw;
}

const AddressesPage = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const { refreshAddresses } = useLocation();
    const [addresses, setAddresses] = useState([]);
    const [rawAddresses, setRawAddresses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [profileName, setProfileName] = useState('');
    const [profilePhone, setProfilePhone] = useState('');

    const fetchAddresses = useCallback(async () => {
        try {
            const { data } = await customerApi.getProfile();
            const profile = data?.result ?? data?.data ?? data;
            const raw = Array.isArray(profile?.addresses) ? profile.addresses : [];
            setRawAddresses(raw);
            setProfileName(profile?.name ?? '');
            setProfilePhone(profile?.phone ?? '');
            setAddresses(raw.map((addr, idx) => ({
                id: addr._id ?? idx,
                type: (addr.label || 'home').charAt(0).toUpperCase() + (addr.label || 'home').slice(1),
                name: profile?.name ?? '',
                address: addr.fullAddress || [addr.landmark, addr.city, addr.state, addr.pincode].filter(Boolean).join(', ') || '',
                city: addr.city,
                state: addr.state,
                pincode: addr.pincode,
                phone: profile?.phone ?? '',
                isDefault: raw.some((a) => a.isDefault) ? Boolean(addr.isDefault) : idx === 0
            })));
        } catch {
            setAddresses([]);
            setRawAddresses([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAddresses();
    }, [fetchAddresses]);

    // Auto-open Add modal when navigated from LocationDrawer with ?add=1
    useEffect(() => {
        if (searchParams.get('add') === '1' && !loading) {
            setSearchParams({}, { replace: true });
            openAddModal();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams, loading]);

    const [isAddOpen, setIsAddOpen] = useState(false);
    const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
    const [pinnedLocation, setPinnedLocation] = useState(null);
    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [selectedAddress, setSelectedAddress] = useState(null);
    const [saving, setSaving] = useState(false);

    const [addForm, setAddForm] = useState({
        type: 'home',
        name: '',
        phone: '',
        address: '',
        landmark: '',
        city: '',
        state: '',
        pincode: ''
    });

    const openAddModal = () => {
        setAddForm({
            type: 'home',
            name: profileName,
            phone: profilePhone || '',
            address: '',
            landmark: '',
            city: '',
            state: '',
            pincode: ''
        });
        setPinnedLocation(null);
        setIsAddOpen(true);
    };

    const handleMapPinConfirmed = (loc) => {
        if (isEditOpen) {
            setEditPinnedLocation({ lat: loc.lat, lng: loc.lng });
            setEditForm((f) => ({
                ...f,
                address: loc.address || f.address || '',
                city: loc.city || loc.locality || f.city || '',
                state: loc.state || f.state || '',
                pincode: loc.pincode || f.pincode || '',
            }));
        } else {
            setPinnedLocation({ lat: loc.lat, lng: loc.lng });
            setAddForm((f) => ({
                ...f,
                address: loc.address || f.address || '',
                city: loc.city || loc.locality || f.city || '',
                state: loc.state || f.state || '',
                pincode: loc.pincode || f.pincode || '',
            }));
        }
        toast.success('Pinned exact location on map');
    };

    const handleSaveNewAddress = async () => {
        const name = addForm.name?.trim();
        const address = addForm.address?.trim();
        const city = addForm.city?.trim();
        const landmark = addForm.landmark?.trim();
        const state = addForm.state?.trim();
        const pincode = addForm.pincode?.trim();
        if (!address) {
            toast.error('Please enter the address');
            return;
        }
        if (!pincode || !/^\d{6}$/.test(pincode)) {
            toast.error('Please enter a valid 6-digit pincode');
            return;
        }
        const newAddr = {
            label: addForm.type.toLowerCase(),
            fullAddress: address,
            ...(landmark && { landmark }),
            ...(city && { city }),
            ...(state && { state }),
            ...(pincode && { pincode })
        };
        setSaving(true);
        try {
            if (pinnedLocation) {
                // The customer confirmed an exact pin on the map — use it directly
                // rather than the approximate centroid a text geocode would return.
                newAddr.location = pinnedLocation;
            } else {
                // Best-effort fallback: store coordinates + placeId from a text geocode
                // so checkout can still calculate distance-based delivery fees.
                try {
                    const query = [address, landmark, city, state, pincode].filter(Boolean).join(', ');
                    const geo = await customerApi.geocodeAddress(query);
                    const loc = geo.data?.result?.location;
                    if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
                        newAddr.location = { lat: loc.lat, lng: loc.lng };
                        if (geo.data?.result?.placeId) newAddr.placeId = geo.data.result.placeId;
                        if (geo.data?.result?.formattedAddress) newAddr.formattedAddress = geo.data.result.formattedAddress;
                    }
                } catch (e) {
                    toast.error(
                        e.response?.data?.message ||
                        'Could not fetch coordinates for this address. Delivery fees may be inaccurate.'
                    );
                }
            }

            await customerApi.updateProfile({
                ...(name && { name }),
                ...(addForm.phone && { phone: addForm.phone.trim() }),
                addresses: [...rawAddresses, newAddr]
            });
            toast.success('Address saved successfully');
            setIsAddOpen(false);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(friendlyAddressErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const [editForm, setEditForm] = useState({
        type: 'home',
        name: '',
        phone: '',
        address: '',
        landmark: '',
        city: '',
        state: '',
        pincode: ''
    });
    const [updating, setUpdating] = useState(false);
    const [editPinnedLocation, setEditPinnedLocation] = useState(null);

    const handleEdit = (addr) => {
        setSelectedAddress(addr);
        setEditForm({
            type: (addr.type || 'Home').toLowerCase(),
            name: addr.name ?? '',
            phone: addr.phone ?? '',
            address: addr.address ?? '',
            landmark: addr.landmark ?? '',
            city: addr.city ?? '',
            state: addr.state ?? '',
            pincode: addr.pincode ?? ''
        });
        setEditPinnedLocation(null);
        setIsEditOpen(true);
    };

    const handleUpdateAddress = async () => {
        if (!selectedAddress) return;
        const address = editForm.address?.trim();
        if (!address) {
            toast.error('Please enter the address');
            return;
        }
        if (!pincode || !/^\d{6}$/.test(pincode)) {
            toast.error('Please enter a valid 6-digit pincode');
            return;
        }
        const idx = addresses.findIndex(a => (a.id === selectedAddress.id) || (a.address === selectedAddress.address && a.type === selectedAddress.type));
        if (idx < 0) {
            setIsEditOpen(false);
            return;
        }
        const updatedRaw = {
            ...(rawAddresses[idx] && typeof rawAddresses[idx] === 'object' ? rawAddresses[idx] : {}),
            label: editForm.type.toLowerCase(),
            fullAddress: address,
            ...(editForm.landmark?.trim() && { landmark: editForm.landmark.trim() }),
            ...(editForm.city?.trim() && { city: editForm.city.trim() }),
            ...(editForm.state?.trim() && { state: editForm.state.trim() }),
            ...(editForm.pincode?.trim() && { pincode: editForm.pincode.trim() })
        };

        if (editPinnedLocation) {
            // An autocomplete suggestion (or the map picker) already resolved an
            // exact, Google-verified location — use it directly instead of
            // re-geocoding the freeform text below.
            updatedRaw.location = editPinnedLocation;
        } else {
            // Best-effort: refresh coordinates + placeId whenever address fields change.
            try {
                const query = [
                    editForm.address?.trim(),
                    editForm.landmark?.trim(),
                    editForm.city?.trim(),
                    editForm.state?.trim(),
                    editForm.pincode?.trim(),
                ].filter(Boolean).join(', ');
                const geo = await customerApi.geocodeAddress(query);
                const loc = geo.data?.result?.location;
                if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
                    updatedRaw.location = { lat: loc.lat, lng: loc.lng };
                    if (geo.data?.result?.placeId) updatedRaw.placeId = geo.data.result.placeId;
                    if (geo.data?.result?.formattedAddress) updatedRaw.formattedAddress = geo.data.result.formattedAddress;
                }
            } catch (e) {
                toast.error(
                    e.response?.data?.message ||
                    'Could not refresh coordinates for this address. Delivery fees may be inaccurate.'
                );
            }
        }

        const updatedAddresses = rawAddresses.map((raw, i) => (i === idx ? updatedRaw : raw));
        setUpdating(true);
        try {
            await customerApi.updateProfile({
                ...(editForm.name?.trim() && { name: editForm.name.trim() }),
                ...(editForm.phone?.trim() && { phone: editForm.phone.trim() }),
                addresses: updatedAddresses
            });
            toast.success('Address updated successfully');
            setIsEditOpen(false);
            setSelectedAddress(null);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(friendlyAddressErrorMessage(err));
        } finally {
            setUpdating(false);
        }
    };

    const handleDelete = (addr) => {
        setSelectedAddress(addr);
        setIsDeleteOpen(true);
    };

    const [settingDefaultId, setSettingDefaultId] = useState(null);

    const handleSetDefault = async (addr) => {
        const idx = addresses.findIndex(a => a.id === addr.id);
        if (idx < 0) return;
        const updatedAddresses = rawAddresses.map((raw, i) => ({
            ...(raw && typeof raw === 'object' ? raw : {}),
            isDefault: i === idx,
        }));
        setSettingDefaultId(addr.id);
        try {
            await customerApi.updateProfile({ addresses: updatedAddresses });
            toast.success('Default address updated');
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(friendlyAddressErrorMessage(err));
        } finally {
            setSettingDefaultId(null);
        }
    };

    const [deleting, setDeleting] = useState(false);

    const handleConfirmDelete = async () => {
        if (!selectedAddress) return;
        const idx = addresses.findIndex(a => (a.id === selectedAddress.id) || (a.address === selectedAddress.address && a.type === selectedAddress.type));
        if (idx < 0) {
            setIsDeleteOpen(false);
            return;
        }
        const updatedAddresses = rawAddresses.filter((_, i) => i !== idx);
        setDeleting(true);
        try {
            await customerApi.updateProfile({ addresses: updatedAddresses });
            toast.success('Address deleted successfully');
            setIsDeleteOpen(false);
            setSelectedAddress(null);
            setLoading(true);
            await fetchAddresses();
            await refreshAddresses?.();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to delete address');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <AccountLayout title="Saved Addresses">
            <div className="max-w-2xl mx-auto md:mx-0 px-4 md:px-0 pt-1 relative z-20 space-y-4">
                {/* Add New Address Button */}
                <button
                    onClick={openAddModal}
                    className="w-full bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-center gap-2 text-slate-700 hover:bg-slate-50 transition-colors group"
                >
                    <div className="h-8 w-8 rounded-lg bg-slate-100 flex items-center justify-center">
                        <Plus size={18} strokeWidth={2.5} />
                    </div>
                    <span className="font-semibold text-sm">Add New Address</span>
                </button>

                {/* Address List */}
                <div className="space-y-4">
                    {loading ? (
                        <div className="bg-white rounded-xl p-6 border border-slate-200 text-center">
                            <p className="text-slate-500 font-medium">Loading addresses...</p>
                        </div>
                    ) : addresses.length === 0 ? (
                        <div className="bg-white rounded-xl p-6 border border-slate-200 text-center">
                            <MapPin size={30} className="mx-auto text-slate-300 mb-3" />
                            <p className="text-slate-700 font-semibold mb-1">No saved addresses</p>
                            <p className="text-slate-500 text-sm">Add your first delivery address above</p>
                        </div>
                    ) : addresses.map((addr) => (
                        <div key={addr.id} className="bg-white rounded-xl p-4 border border-slate-200 relative overflow-hidden">
                            {addr.isDefault && (
                                <div className="absolute top-0 right-0 bg-slate-900 text-white text-[10px] font-semibold px-2.5 py-1 rounded-bl-lg uppercase tracking-wide">
                                    Default
                                </div>
                            )}

                            <div className="flex items-start gap-3">
                                <div className="h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 flex-shrink-0">
                                    {addr.type === 'Home' ? <Home size={18} /> : addr.type === 'Work' ? <Briefcase size={18} /> : <MapPin size={18} />}
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2 mb-0.5">
                                        <h3 className="text-sm font-semibold text-slate-800">{addr.type}</h3>
                                    </div>
                                    <p className="text-slate-800 font-medium text-sm mb-1">{addr.name}</p>
                                    <p className="text-slate-500 text-xs leading-relaxed mb-1">{addr.address}</p>
                                    <p className="text-slate-500 text-xs mb-2">{[addr.city, addr.state, addr.pincode].filter(Boolean).join(', ')}</p>
                                    <p className="text-slate-700 font-medium text-xs">Phone: {addr.phone}</p>
                                </div>
                            </div>

                            <div className="mt-4 flex items-center gap-2 pt-3 border-t border-slate-100">
                                {!addr.isDefault && (
                                    <button
                                        onClick={() => handleSetDefault(addr)}
                                        disabled={settingDefaultId === addr.id}
                                        className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 font-medium text-xs hover:bg-slate-200 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                                    >
                                        {settingDefaultId === addr.id ? 'Setting...' : 'Set as Default'}
                                    </button>
                                )}
                                <button
                                    onClick={() => handleEdit(addr)}
                                    className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 font-medium text-xs hover:bg-slate-200 transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <Edit2 size={14} /> Edit
                                </button>
                                <button
                                    onClick={() => handleDelete(addr)}
                                    className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 font-medium text-xs hover:bg-slate-200 transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <Trash2 size={14} /> Delete
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Add Address Modal */}
            <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Add New Address</DialogTitle>
                        <DialogDescription>
                            Enter your delivery details below.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label>Address Type</Label>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'home' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'home' }))}>Home</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'work' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'work' }))}>Work</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${addForm.type === 'other' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setAddForm(f => ({ ...f, type: 'other' }))}>Other</Button>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="name">Full Name</Label>
                            <Input id="name" placeholder="John Doe" value={addForm.name} onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="phone">Phone Number</Label>
                            <Input id="phone" type="tel" inputMode="numeric" maxLength={10} placeholder="9876543210" value={addForm.phone} onChange={e => setAddForm(f => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="address">Address</Label>
                            <AddressAutocompleteInput
                                id="address"
                                placeholder="Start typing your address..."
                                value={addForm.address}
                                onChange={(val) => setAddForm(f => ({ ...f, address: val }))}
                                onSelect={(place) => {
                                    setPinnedLocation({ lat: place.lat, lng: place.lng });
                                    setAddForm(f => ({
                                        ...f,
                                        address: place.formattedAddress,
                                        city: place.city || f.city,
                                        state: place.state || f.state,
                                        pincode: place.pincode || f.pincode,
                                    }));
                                }}
                            />
                            <p className="text-[11px] text-slate-400">Pick a suggestion for an exact, deliverable address.</p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-fit gap-1.5 text-xs"
                                onClick={() => setIsMapPickerOpen(true)}
                            >
                                <MapPin className="w-3.5 h-3.5 text-primary" />
                                {editPinnedLocation ? 'Pinned on map (change)' : 'Pin exact location on map'}
                            </Button>
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsMapPickerOpen(true)}
                            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                                pinnedLocation
                                    ? 'border-primary bg-brand-50 text-primary'
                                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            <MapPin size={16} />
                            {pinnedLocation ? 'Exact location pinned on map ✓' : 'Pin exact location on map'}
                        </button>
                        <div className="grid gap-2">
                            <Label htmlFor="landmark">Nearest Landmark (optional)</Label>
                            <Input
                                id="landmark"
                                placeholder="Near City Mall, Opp. Temple"
                                value={addForm.landmark}
                                onChange={e => setAddForm(f => ({ ...f, landmark: e.target.value }))}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="city">City</Label>
                                <Input id="city" placeholder="New Delhi" value={addForm.city} onChange={e => setAddForm(f => ({ ...f, city: e.target.value }))} />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="state">State</Label>
                                <Input id="state" placeholder="Delhi" value={addForm.state} onChange={e => setAddForm(f => ({ ...f, state: e.target.value }))} />
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="pincode">Pincode</Label>
                            <Input id="pincode" type="text" inputMode="numeric" maxLength={6} placeholder="110075" value={addForm.pincode} onChange={e => setAddForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsAddOpen(false)} disabled={saving}>Cancel</Button>
                        <Button className="bg-primary hover:bg-[#0b721b]" onClick={handleSaveNewAddress} disabled={saving}>{saving ? 'Saving...' : 'Save Address'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Edit Address Modal */}
            <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Edit Address</DialogTitle>
                        <DialogDescription>
                            Update your delivery details.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label>Address Type</Label>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'home' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'home' }))}>Home</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'work' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'work' }))}>Work</Button>
                                <Button type="button" variant="outline" className={`flex-1 ${editForm.type === 'other' ? 'border-primary text-primary bg-brand-50' : ''}`} onClick={() => setEditForm(f => ({ ...f, type: 'other' }))}>Other</Button>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-name">Full Name</Label>
                            <Input id="edit-name" value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-phone">Phone Number</Label>
                            <Input id="edit-phone" type="tel" inputMode="numeric" maxLength={10} value={editForm.phone} onChange={e => setEditForm(f => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-address">Address</Label>
                            <AddressAutocompleteInput
                                id="edit-address"
                                value={editForm.address}
                                onChange={(val) => setEditForm(f => ({ ...f, address: val }))}
                                onSelect={(place) => {
                                    setEditPinnedLocation({ lat: place.lat, lng: place.lng });
                                    setEditForm(f => ({
                                        ...f,
                                        address: place.formattedAddress,
                                        city: place.city || f.city,
                                        state: place.state || f.state,
                                        pincode: place.pincode || f.pincode,
                                    }));
                                }}
                            />
                            <p className="text-[11px] text-slate-400">Pick a suggestion for an exact, deliverable address.</p>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-fit gap-1.5 text-xs"
                                onClick={() => setIsMapPickerOpen(true)}
                            >
                                <MapPin className="w-3.5 h-3.5 text-primary" />
                                {editPinnedLocation ? 'Pinned on map (change)' : 'Pin exact location on map'}
                            </Button>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-landmark">Nearest Landmark (optional)</Label>
                            <Input
                                id="edit-landmark"
                                placeholder="Near City Mall, Opp. Temple"
                                value={editForm.landmark}
                                onChange={e => setEditForm(f => ({ ...f, landmark: e.target.value }))}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="edit-city">City</Label>
                                <Input id="edit-city" placeholder="New Delhi" value={editForm.city} onChange={e => setEditForm(f => ({ ...f, city: e.target.value }))} />
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="edit-state">State</Label>
                                <Input id="edit-state" placeholder="Delhi" value={editForm.state} onChange={e => setEditForm(f => ({ ...f, state: e.target.value }))} />
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-pincode">Pincode</Label>
                            <Input id="edit-pincode" type="text" inputMode="numeric" maxLength={6} placeholder="110075" value={editForm.pincode} onChange={e => setEditForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setIsEditOpen(false)} disabled={updating}>Cancel</Button>
                        <Button className="bg-primary hover:bg-[#0b721b]" onClick={handleUpdateAddress} disabled={updating}>{updating ? 'Updating...' : 'Update Address'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation Modal */}
            <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle className="text-red-600">Delete Address?</DialogTitle>
                        <DialogDescription>
                            Are you sure you want to delete this address? This action cannot be undone.
                        </DialogDescription>
                    </DialogHeader>

                    {selectedAddress && (
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 my-2">
                            <div className="flex items-center gap-2 mb-1">
                                <span className="font-bold text-slate-800">{selectedAddress.type}</span>
                            </div>
                            <p className="text-slate-600 text-sm">{selectedAddress.address}</p>
                        </div>
                    )}

                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button variant="outline" onClick={() => setIsDeleteOpen(false)} disabled={deleting}>Cancel</Button>
                        <Button variant="destructive" className="bg-red-500 hover:bg-red-600" onClick={handleConfirmDelete} disabled={deleting}>{deleting ? 'Deleting...' : 'Delete'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <MapPicker
                isOpen={isMapPickerOpen}
                onClose={() => setIsMapPickerOpen(false)}
                onConfirm={handleMapPinConfirmed}
                initialLocation={isEditOpen ? editPinnedLocation : pinnedLocation}
                preferCurrentLocationOnOpen={!(isEditOpen ? editPinnedLocation : pinnedLocation)}
                showRadius={false}
            />
        </AccountLayout>
    );
};

export default AddressesPage;

