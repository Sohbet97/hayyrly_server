import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, MapPin, Check } from 'lucide-react'
import { usePageHeader } from '../components/shell/AdminShell.jsx'
import { useTZ } from '../design/tokens.js'
import { useT } from '../i18n/useT.js'
import { useApi } from '../api/useApi.js'
import LiveMap from '../components/map/LiveMap.jsx'
import { listClients } from '../api/clients.js'
import { listCities } from '../api/cities.js'
import { listDrivers } from '../api/drivers.js'
import { createOrder, getOrderPrice, reverseGeocode } from '../api/orders.js'

// Straight-line estimate — good enough for a price preview; the actual ride
// distance is measured live from the driver's GPS track once the trip starts
// (see socket/orderSocket.js), same as every other order in this system.
function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371
  const dLat = (bLat - aLat) * Math.PI / 180
  const dLng = (bLng - aLng) * Math.PI / 180
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.asin(Math.sqrt(s))
}

export default function OrderCreatePage({ shell }) {
  const TZ = useTZ()
  const t = useT()
  const navigate = useNavigate()

  const [clientSearch, setClientSearch] = useState('')
  const [clientResults, setClientResults] = useState([])
  const [client, setClient] = useState(null) // { id, full_name, phone } | { phone, full_name } (new)
  const [newClientMode, setNewClientMode] = useState(false)

  const [cityId, setCityId] = useState('')
  const [paymentType, setPaymentType] = useState('cash')
  const [pickMode, setPickMode] = useState(null) // 'start' | 'end' | null
  const [start, setStart] = useState({ address: '', lat: null, lng: null })
  const [end, setEnd] = useState({ address: '', lat: null, lng: null })
  const [taxiId, setTaxiId] = useState('')
  const [price, setPrice] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const { data: citiesData } = useApi(() => listCities(), [])
  const cities = citiesData?.data ?? []

  const { data: driversData } = useApi(
    () => (cityId ? listDrivers({ cityId, isActive: true, limit: 200 }) : Promise.resolve({ data: [] })),
    [cityId],
  )
  const drivers = driversData?.data ?? []

  // Debounced client search.
  useEffect(() => {
    if (!clientSearch.trim() || newClientMode) { setClientResults([]); return }
    let cancelled = false
    const timer = setTimeout(() => {
      listClients({ search: clientSearch, limit: 8 })
        .then(res => { if (!cancelled) setClientResults(res.data ?? []) })
        .catch(() => {})
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [clientSearch, newClientMode])

  const distanceKm = (start.lat != null && end.lat != null)
    ? Math.round(haversineKm(start.lat, start.lng, end.lat, end.lng) * 10) / 10
    : 0

  useEffect(() => {
    if (!cityId) { setPrice(null); return }
    let cancelled = false
    getOrderPrice(cityId, distanceKm)
      .then(res => { if (!cancelled && res.status) setPrice(res.price) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [cityId, distanceKm])

  function onPick(lat, lng) {
    const mode = pickMode
    if (!mode) return
    setPickMode(null)
    if (mode === 'start') setStart({ address: '', lat, lng })
    else setEnd({ address: '', lat, lng })
    reverseGeocode(lat, lng).then(place => {
      if (!place) return
      if (mode === 'start') setStart(s => ({ ...s, address: place.name ?? s.address }))
      else setEnd(s => ({ ...s, address: place.name ?? s.address }))
    })
  }

  function selectClient(c) {
    setClient(c)
    setClientResults([])
    setClientSearch('')
    setNewClientMode(false)
  }

  async function submit(e) {
    e.preventDefault()
    setError('')

    if (!client) { setError(t('orderCreate.validationClient')); return }
    if (start.lat == null) { setError(t('orderCreate.validationStart')); return }
    if (!cityId) { setError(t('orderCreate.validationCity')); return }

    setSaving(true)
    try {
      const payload = {
        ...(client.id ? { clientId: client.id } : { clientPhone: client.phone, clientName: client.full_name }),
        cityId: parseInt(cityId, 10),
        startAddress: start.address || `${start.lat.toFixed(5)}, ${start.lng.toFixed(5)}`,
        startLat: start.lat,
        startLng: start.lng,
        ...(end.lat != null ? {
          endAddress: end.address || `${end.lat.toFixed(5)}, ${end.lng.toFixed(5)}`,
          endLat: end.lat,
          endLng: end.lng,
        } : {}),
        distanceKm,
        paymentType,
        ...(taxiId ? { taxiId: parseInt(taxiId, 10) } : {}),
      }
      const res = await createOrder(payload)
      navigate(`/orders/${res.order.id}`)
    } catch (err) {
      setError(err.message || t('orderCreate.createError'))
    } finally {
      setSaving(false)
    }
  }

  usePageHeader({ title: t('orderCreate.title'), subtitle: t('orderCreate.subtitle') })

  const selectedOrderForMap = (start.lat != null) ? {
    id: 'draft', startLat: start.lat, startLng: start.lng,
    endLat: end.lat, endLng: end.lng, from: start.address, to: end.address,
  } : null

  return (
    <div style={{ display: 'flex', height: '100%', gap: 12, padding: '14px 16px', boxSizing: 'border-box' }}>
      <form onSubmit={submit} style={{ width: 380, flexShrink: 0, display: 'flex', flexDirection: 'column',
        gap: 14, overflowY: 'auto', paddingRight: 4 }}>

        <Section title={t('orderCreate.clientSection')} TZ={TZ}>
          {client ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '9px 12px', borderRadius: 10, border: `1.5px solid ${TZ.line}`, background: TZ.surface2 }}>
              <div>
                <div style={{ fontFamily: TZ.sans, fontSize: 13, fontWeight: 700, color: TZ.ink }}>{client.full_name}</div>
                <div style={{ fontFamily: TZ.mono, fontSize: 11.5, color: TZ.muted }}>{client.phone}</div>
              </div>
              <button type="button" onClick={() => setClient(null)}
                style={{ border: 0, background: 'none', color: TZ.navy, fontFamily: TZ.sans,
                  fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                {t('orderCreate.clientChange')}
              </button>
            </div>
          ) : newClientMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input placeholder={t('orderCreate.clientNewPhone')} value={clientSearch}
                onChange={e => setClientSearch(e.target.value)} style={inputStyle(TZ)} />
              <NewClientNameField TZ={TZ} t={t} phone={clientSearch} onCreate={selectClient} />
              <button type="button" onClick={() => setNewClientMode(false)}
                style={{ alignSelf: 'flex-start', border: 0, background: 'none', color: TZ.muted,
                  fontFamily: TZ.sans, fontSize: 12, cursor: 'pointer' }}>{t('orderCreate.cancel')}</button>
            </div>
          ) : (
            <div style={{ position: 'relative' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
                borderRadius: 10, border: `1.5px solid ${TZ.line}`, background: TZ.surface2 }}>
                <Search size={14} color={TZ.muted} />
                <input value={clientSearch} onChange={e => setClientSearch(e.target.value)}
                  placeholder={t('orderCreate.clientSearchPlaceholder')}
                  style={{ flex: 1, border: 0, outline: 'none', background: 'transparent', fontFamily: TZ.sans, fontSize: 13, color: TZ.ink }} />
              </div>
              {clientSearch.trim() && (
                <div style={{ marginTop: 4, borderRadius: 10, border: `1px solid ${TZ.line}`,
                  background: TZ.surface, maxHeight: 200, overflowY: 'auto' }}>
                  {clientResults.map(c => (
                    <div key={c.id} onClick={() => selectClient(c)}
                      style={{ padding: '8px 12px', cursor: 'pointer', fontFamily: TZ.sans, fontSize: 12.5, color: TZ.ink }}>
                      <div style={{ fontWeight: 600 }}>{c.full_name}</div>
                      <div style={{ fontFamily: TZ.mono, fontSize: 11, color: TZ.muted }}>{c.phone}</div>
                    </div>
                  ))}
                  <div onClick={() => setNewClientMode(true)}
                    style={{ padding: '8px 12px', cursor: 'pointer', fontFamily: TZ.sans, fontSize: 12.5,
                      fontWeight: 600, color: TZ.navy, borderTop: clientResults.length ? `1px solid ${TZ.lineSoft}` : 0 }}>
                    + {t('orderCreate.clientNoMatch')}
                  </div>
                </div>
              )}
            </div>
          )}
        </Section>

        <Section title={t('orderCreate.citySection')} TZ={TZ}>
          <select required value={cityId} onChange={e => setCityId(e.target.value)} style={inputStyle(TZ)}>
            <option value="">{t('orderCreate.cityPlaceholder')}</option>
            {cities.map(c => <option key={c.id} value={c.id}>{c.name_tm}</option>)}
          </select>
        </Section>

        <Section title={t('orderCreate.routeSection')} TZ={TZ}>
          <LocationField TZ={TZ} t={t} label={t('orderCreate.pickStart')} picking={pickMode === 'start'}
            value={start.address} point={start} onPick={() => setPickMode(m => m === 'start' ? null : 'start')}
            onChange={addr => setStart(s => ({ ...s, address: addr }))}
            placeholder={t('orderCreate.startAddressPlaceholder')} />
          <LocationField TZ={TZ} t={t} label={t('orderCreate.pickEnd')} picking={pickMode === 'end'}
            value={end.address} point={end} onPick={() => setPickMode(m => m === 'end' ? null : 'end')}
            onChange={addr => setEnd(s => ({ ...s, address: addr }))}
            placeholder={t('orderCreate.endAddressPlaceholder')} />
        </Section>

        <Section title={t('orderCreate.paymentSection')} TZ={TZ}>
          <select value={paymentType} onChange={e => setPaymentType(e.target.value)} style={inputStyle(TZ)}>
            <option value="cash">{t('orderCreate.paymentCash')}</option>
            <option value="balance">{t('orderCreate.paymentBalance')}</option>
          </select>
        </Section>

        <Section title={t('orderCreate.driverSection')} TZ={TZ}>
          <select value={taxiId} onChange={e => setTaxiId(e.target.value)} style={inputStyle(TZ)}>
            <option value="">{t('orderCreate.driverBroadcast')}</option>
            {drivers.map(d => (
              <option key={d.id} value={d.id}>{`${d.first_name} ${d.last_name}`.trim()}</option>
            ))}
          </select>
        </Section>

        {price != null && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '10px 12px', borderRadius: 10, background: TZ.surface2 }}>
            <span style={{ fontFamily: TZ.sans, fontSize: 12.5, color: TZ.muted }}>{t('orderCreate.priceLabel')}</span>
            <span style={{ fontFamily: TZ.sans, fontSize: 15, fontWeight: 800, color: TZ.ink }}>{price.toFixed(2)} TMT</span>
          </div>
        )}

        {error && <div style={{ fontFamily: TZ.sans, fontSize: 12.5, color: TZ.red }}>{error}</div>}

        <button type="submit" disabled={saving}
          style={{ padding: '11px 18px', borderRadius: 10, border: 0, background: TZ.navy, color: '#fff',
            fontFamily: TZ.sans, fontSize: 13.5, fontWeight: 700, cursor: saving ? 'default' : 'pointer',
            opacity: saving ? 0.6 : 1 }}>
          {t('orderCreate.submit')}
        </button>
      </form>

      <div style={{ flex: 1, borderRadius: 12, overflow: 'hidden', border: `1px solid ${TZ.line}` }}>
        <LiveMap pickable={pickMode !== null} onPick={onPick} selectedOrder={selectedOrderForMap} />
      </div>
    </div>
  )
}

function Section({ title, TZ, children }) {
  return (
    <div>
      <div style={{ fontFamily: TZ.sans, fontSize: 11, fontWeight: 700, color: TZ.muted,
        textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  )
}

function LocationField({ TZ, label, picking, value, point, onPick, onChange, placeholder }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
          style={{ ...inputStyle(TZ), flex: 1 }} />
        <button type="button" onClick={onPick}
          style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0 12px', borderRadius: 10,
            border: `1.5px solid ${picking ? TZ.navy : TZ.line}`, background: picking ? TZ.navy : TZ.surface2,
            color: picking ? '#fff' : TZ.body, cursor: 'pointer' }}>
          {point.lat != null ? <Check size={14} /> : <MapPin size={14} />}
        </button>
      </div>
      {picking && (
        <div style={{ fontFamily: TZ.sans, fontSize: 11, color: TZ.navy, marginTop: 4 }}>{label}</div>
      )}
    </div>
  )
}

function NewClientNameField({ TZ, t, phone, onCreate }) {
  const [name, setName] = useState('')
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <input placeholder={t('orderCreate.clientNewName')} value={name}
        onChange={e => setName(e.target.value)} style={{ ...inputStyle(TZ), flex: 1 }} />
      <button type="button" disabled={!phone.trim() || !name.trim()}
        onClick={() => onCreate({ phone: phone.trim(), full_name: name.trim() })}
        style={{ padding: '0 14px', borderRadius: 10, border: 0, background: TZ.navy, color: '#fff',
          fontFamily: TZ.sans, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
        <Check size={14} />
      </button>
    </div>
  )
}

function inputStyle(TZ) {
  return { padding: '10px 12px', borderRadius: 10, border: `1.5px solid ${TZ.line}`,
    background: TZ.surface2, fontFamily: TZ.sans, fontSize: 13, color: TZ.ink, outline: 'none',
    width: '100%', boxSizing: 'border-box' }
}
