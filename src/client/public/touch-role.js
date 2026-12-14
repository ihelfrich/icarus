// Gives the home page a role by screen size: a phone is the hand controller, a tablet is the command display.
(() => {
  'use strict'
  const short = Math.min(screen.width, screen.height)
  const device = short < 600 ? 'phone' : short < 1100 && navigator.maxTouchPoints > 0 ? 'tablet' : 'desk'
  document.documentElement.dataset.device = device
  addEventListener('DOMContentLoaded', () => {
    const line = document.getElementById('role-line')
    if (line) line.textContent = device === 'phone' ? 'This phone is your hand controller. Flight keys come first, planners are one tap away.'
      : device === 'tablet' ? 'This iPad is your command display. Maps and planners come first, with the flight deck and its live view beside them.' : ''
    // Paired by address: offer the move to this Mac's network name, which survives a new Wi-Fi address and works over a cable link.
    const stay = document.getElementById('stay-paired')
    if (stay && /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) stay.hidden = false
  })
})()
