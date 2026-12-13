const RADII = [
  { label: '20 ly', radius: 20 },
  { label: '40 ly', radius: 40 },
  { label: '2 jumps', byJumpRange: true },
  { label: '80 ly', radius: 80 }
]

export default function NavigationNearbyPanel ({ origin, selection, setSelection, data, loading, error }) {
  const systems = data?.systems || []

  return (
    <div className='navigation-panel__list'>
      <div className='scrollable'>
        <div style={{ display: 'flex', gap: '.5rem', padding: '1rem 1.5rem .5rem' }}>
          {RADII.map(opt => (
            <button
              key={opt.label}
              className={(selection.byJumpRange ? selection.byJumpRange === opt.byJumpRange : selection.radius === opt.radius) ? 'button--active' : ''}
              onClick={() => setSelection(opt)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <p className='text-info' style={{ padding: '0 1.5rem' }}>
          {origin ? <>Origin <span className='text-primary'>{origin}</span></> : 'Waiting for current system'}
          {data?.jumpRangeNote && (
            <span className='text-muted'>
              {' '}&middot; max jump {data.jumpRangeNote.maxJumpRange.toFixed(1)} ly &middot; capped to {data.jumpRangeNote.cappedTo} ly
            </span>
          )}
        </p>

        {loading && <p className='text-muted' style={{ padding: '0 1.5rem' }}>Scanning neighborhood&hellip;</p>}
        {error && <p className='text-danger' style={{ padding: '0 1.5rem' }}>{error}</p>}

        {!loading && !error && (
          <table className='table--animated table--interactive'>
            <thead>
              <tr>
                <th className='text-info'>System</th>
                <th className='hidden-small'>Star</th>
                <th style={{ textAlign: 'right' }}>Distance</th>
              </tr>
            </thead>
            <tbody className='fx-fade-in'>
              {systems.length === 0 && (
                <tr><td colSpan='3' className='text-muted text-center'>No systems found in range</td></tr>
              )}
              {systems.map(sys => (
                <tr key={sys.name} tabIndex='2'>
                  <td>
                    <a href={`/system-atlas.html?system=${encodeURIComponent(sys.name)}`}>
                      <i className='icon icarus-terminal-system-orbits float-left' style={{ marginRight: '.5rem' }} />
                      {sys.name}
                    </a>
                  </td>
                  <td className='hidden-small text-no-wrap'>
                    {sys.star || '—'}
                    {sys.scoopable && <span className='text-secondary'> &middot; scoopable</span>}
                  </td>
                  <td className='text-right text-no-wrap'>
                    {typeof sys.distance === 'number' ? `${sys.distance.toFixed(1)} ly` : '—'}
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
