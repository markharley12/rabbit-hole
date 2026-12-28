import { configure } from '@testing-library/dom'

// How long findBy… and waitFor keep looking. The default 1 s has to cover
// loading the whole lesson chunk, and ran out on a busy machine.
configure({ asyncUtilTimeout: 20000 })
