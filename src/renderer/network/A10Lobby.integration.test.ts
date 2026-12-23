import { expect, it } from 'vitest'
import { multiplayerClients, pushState, waitFor } from '../../test/multiplayerClients'
import { A10C } from '../data/aircraft/a10c'
import { storesForSelection } from '../data/hardpoints/presetStores'
import { decodeNetStores, netStores } from '../data/weapons/netStores'

const { startServer, joinClient } = multiplayerClients()

it('another player sees the A-10C and its stores', async () => {
  const server = await startServer()
  const attacker = await joinClient(server.port, 'Warthog', A10C.id, 'BLUE')
  const wingman = await joinClient(server.port, 'Wingman', 'f16c', 'RED')
  const stores = storesForSelection(A10C, { W1: 'aim9x', W3: 'agm65d', W4: 'mk82', E4: 'hydra70_he' })
  const expectedWireStores = netStores(stores)
  const findAttacker = () => wingman.getRemoteSnapshots().find(peer => peer.playerId === attacker.getLocalPlayerId())

  attacker.startMatch()
  await waitFor(() => wingman.getMatchState().phase === 'LIVE', 'match did not start')
  pushState(attacker, [0, 0, -5000], { stores: expectedWireStores })
  await waitFor(() => findAttacker()?.state?.stores?.length === expectedWireStores.length, 'A-10C stores did not reach its peer')

  const snapshot = findAttacker()!
  expect(snapshot.profile.aircraftId).toBe('a10c')
  expect(snapshot.state?.stores).toEqual(expectedWireStores)
  expect(decodeNetStores(A10C, snapshot.state!.stores!)).toEqual(stores)
  expect(stores.map(({ weaponId, remainingRounds }) => [weaponId, remainingRounds])).toEqual([
    ['aim9x', 1], ['agm65d', 1], ['mk82', 1], ['hydra70_he', 7],
  ])
})
