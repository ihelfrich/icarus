import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import animateTableEffect from 'lib/animate-table-effect'
import { useSocket, sendEvent } from 'lib/socket'
import { NavPanelNavItems } from 'lib/navigation-items'
import Layout from 'components/layout'
import Panel from 'components/panel'
import NavigationNearbyPanel from 'components/panels/nav/navigation-nearby-panel'

export default function NavNearbyPage () {
  const router = useRouter()
  const { query } = router
  const { connected, active, ready } = useSocket()
  const [componentReady, setComponentReady] = useState(false)
  const [origin, setOrigin] = useState()
  const [selection, setSelection] = useState({ byJumpRange: true })
  const [data, setData] = useState()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState()

  useEffect(animateTableEffect, [data])

  const load = async (opt) => {
    setLoading(true)
    setError(null)
    const result = await sendEvent('getNearbySystems', opt)
    setLoading(false)
    if (result?.error === 'POSITION_UNKNOWN') {
      setError('Current position unknown. Enter the game to record your location.')
    } else if (result?.error === 'JUMP_RANGE_UNKNOWN') {
      setError("Your ship's recorded max jump range is unknown yet. Jump at least once, or pick a fixed radius.")
    } else if (result?.error) {
      setError('Neighborhood lookup failed.')
    } else {
      setOrigin(result?.origin)
      setData(result)
    }
  }

  useEffect(async () => {
    if (!connected || !router.isReady) return
    await load(selection)
    setComponentReady(true)
  }, [connected, ready, router.isReady])

  const changeSelection = async (opt) => {
    setSelection(opt)
    await load(opt)
  }

  return (
    <Layout connected={connected} active={active} ready={ready} loader={!componentReady}>
      <Panel layout='full-width' navigation={NavPanelNavItems('Nearby', query)}>
        <NavigationNearbyPanel origin={origin} selection={selection} setSelection={changeSelection} data={data} loading={loading} error={error} />
      </Panel>
    </Layout>
  )
}
