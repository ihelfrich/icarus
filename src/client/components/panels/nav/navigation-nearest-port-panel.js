const SERVICES = [
  { label: 'Refuel', service: 'refuel' },
  { label: 'Repair', service: 'repair' },
  { label: 'Cartographics', service: 'universal-cartographics' },
  { label: 'Shipyard', service: 'shipyard' },
  { label: 'Outfitting', service: 'outfitting' },
  { label: 'Search & Rescue', service: 'search-and-rescue' },
  { label: 'Interstellar Factors', service: 'interstellar-factors' },
  { label: 'Material Trader', service: 'material-trader' },
  { label: 'Technology Broker', service: 'technology-broker' },
  { label: 'Black Market', service: 'black-market' }
]

const PADS = [
  { label: 'Pad 1', pad: 1 },
  { label: 'Pad 2', pad: 2 },
  { label: 'Pad 3', pad: 3 }
]

export default function NavigationNearestPortPanel ({ origin, selection, setSelection, data, loading, error }) {
  const ports = data?.ports || []

  return (
    <div className='navigation-panel__list'>
      <div className='scrollable'>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem', padding: '1rem 1.5rem 0' }}>
          {SERVICES.map(opt => (
            <button
              key={opt.service}
              className={selection.service === opt.service ? 'button--active' : ''}
              onClick={() => setSelection({ ...selection, service: opt.service })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '.5rem', padding: '.5rem 1.5rem .5rem' }}>
          {PADS.map(opt => (
            <button
              key={opt.pad}
              className={selection.pad === opt.pad ? 'button--active' : ''}
              onClick={() => setSelection({ ...selection, pad: opt.pad })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <p className='text-info' style={{ padding: '0 1.5rem' }}>
          {origin ? <>Origin <span className='text-primary'>{origin}</span></> : 'Waiting for current system'}
          {data?.notice && <span className='text-muted'> &middot; {data.notice}</span>}
        </p>

        {loading && <p className='text-muted' style={{ padding: '0 1.5rem' }}>Searching for stations&hellip;</p>}
        {error && <p className='text-danger' style={{ padding: '0 1.5rem' }}>{error}</p>}

        {!loading && !error && (
          <table className='table--animated table--interactive'>
            <thead>
              <tr>
                <th className='text-info'>Station</th>
                <th>System</th>
                <th className='hidden-small'>Pad</th>
                <th style={{ textAlign: 'right' }}>Distance</th>
              </tr>
            </thead>
            <tbody className='fx-fade-in'>
              {ports.length === 0 && (
                <tr><td colSpan='4' className='text-muted text-center'>No stations found for this service and pad size</td></tr>
              )}
              {ports.map(port => (
                <tr key={`${port.system}-${port.station}`} tabIndex='2'>
                  <td>
                    <i className='icon icarus-terminal-coriolis-starport float-left' style={{ marginRight: '.5rem' }} />
                    {port.station}
                  </td>
                  <td>
                    <a href={`/system-atlas.html?system=${encodeURIComponent(port.system)}`}>
                      {port.system}
                    </a>
                  </td>
                  <td className='hidden-small text-no-wrap'>
                    {typeof port.pad === 'number' ? `Pad ${port.pad}` : '—'}
                  </td>
                  <td className='text-right text-no-wrap'>
                    {typeof port.distanceLy === 'number' ? `${port.distanceLy.toFixed(1)} ly` : '—'}
                    {typeof port.arrivalLs === 'number' && <span className='text-muted'> &middot; {port.arrivalLs.toFixed(0)} ls</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
