import React from 'react';
import { ChevronLeft, MapPin, Mail, Phone, Building2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSettings } from '@core/context/SettingsContext';

// Public (no login) so reviewers such as Meta business verification can see it.
const ContactPage = () => {
    const navigate = useNavigate();
    const { settings } = useSettings();
    const legalName = settings?.companyName || 'APNADUKAN PRIVATE LIMITED';

    const rows = [
        { icon: Building2, label: 'Company', value: legalName },
        { icon: MapPin, label: 'Registered Address', value: settings?.address },
        { icon: Mail, label: 'Email', value: settings?.supportEmail, href: settings?.supportEmail && `mailto:${settings.supportEmail}` },
        { icon: Phone, label: 'Phone', value: settings?.supportPhone, href: settings?.supportPhone && `tel:${settings.supportPhone}` },
    ].filter((r) => r.value);

    return (
        <div className="min-h-screen bg-slate-50 font-sans pb-24">
            <div className="sticky top-0 z-30 bg-slate-50/95 backdrop-blur-sm px-4 pt-4 pb-3 border-b border-slate-200/60 mb-4 flex items-center gap-2 md:static md:max-w-3xl md:mx-auto md:w-full md:bg-transparent md:border-0 md:pt-6 md:pb-0 md:mb-2">
                <button
                    onClick={() => navigate(-1)}
                    aria-label="Go back"
                    className="w-10 h-10 md:hidden flex items-center justify-center hover:bg-slate-200/70 rounded-full transition-colors -ml-1"
                >
                    <ChevronLeft size={22} className="text-slate-800" />
                </button>
                <h1 className="text-xl md:text-2xl font-semibold text-slate-900 tracking-tight">Contact Us</h1>
            </div>

            <div className="px-4 pt-1 max-w-3xl mx-auto">
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {rows.map(({ icon: Icon, label, value, href }) => (
                        <div key={label} className="flex items-start gap-3 p-4">
                            <div className="h-9 w-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
                                <Icon size={18} />
                            </div>
                            <div className="text-sm">
                                <p className="text-slate-500">{label}</p>
                                {href
                                    ? <a href={href} className="font-medium text-slate-900 underline break-all">{value}</a>
                                    : <p className="font-medium text-slate-900 whitespace-pre-line">{value}</p>}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default ContactPage;
