// The widget library: every widget content may name, and nothing else.
// schema/widgets.json describes the same names and their params for the
// validator; registry.test.ts fails if the two lists differ.

import type { ReactNode } from 'react'
import { BoxDiagram } from './BoxDiagram.tsx'
import type { BoxDiagramParams } from './BoxDiagram.tsx'
import { Chance } from './Chance.tsx'
import type { ChanceParams } from './Chance.tsx'
import { Cores } from './Cores.tsx'
import type { CoresParams } from './Cores.tsx'
import { DescentPath } from './DescentPath.tsx'
import type { DescentPathParams } from './DescentPath.tsx'
import { DependentColumns } from './DependentColumns.tsx'
import type { DependentColumnsParams } from './DependentColumns.tsx'
import { Drawing } from './Drawing.tsx'
import type { DrawingParams } from './Drawing.tsx'
import { Graph } from './Graph.tsx'
import type { GraphParams } from './Graph.tsx'
import { LineFitter } from './LineFitter.tsx'
import type { LineFitterParams } from './LineFitter.tsx'
import { Logic } from './Logic.tsx'
import type { LogicParams } from './Logic.tsx'
import { Lookup } from './Lookup.tsx'
import type { LookupParams } from './Lookup.tsx'
import { Network } from './Network.tsx'
import type { NetworkParams } from './Network.tsx'
import { Notes } from './Notes.tsx'
import type { NotesParams } from './Notes.tsx'
import { PcaScatter } from './PcaScatter.tsx'
import type { PcaScatterParams } from './PcaScatter.tsx'
import { SvdGeometry } from './SvdGeometry.tsx'
import type { SvdGeometryParams } from './SvdGeometry.tsx'
import { Truss } from './Truss.tsx'
import type { TrussParams } from './Truss.tsx'

// Params are checked against schema/widgets.json before content is published,
// so each widget takes its own params type on trust. (A function taking
// { params: never } accepts any of them.)
type AnyWidget = (props: { params: never }) => ReactNode

export const registry: Record<string, AnyWidget> = {
  'line-fitter': LineFitter satisfies (props: { params: LineFitterParams }) => ReactNode,
  'dependent-columns': DependentColumns satisfies (props: { params: DependentColumnsParams }) => ReactNode,
  'svd-geometry': SvdGeometry satisfies (props: { params: SvdGeometryParams }) => ReactNode,
  'pca-scatter': PcaScatter satisfies (props: { params: PcaScatterParams }) => ReactNode,
  cores: Cores satisfies (props: { params: CoresParams }) => ReactNode,
  'descent-path': DescentPath satisfies (props: { params: DescentPathParams }) => ReactNode,
  drawing: Drawing satisfies (props: { params: DrawingParams }) => ReactNode,
  graph: Graph satisfies (props: { params: GraphParams }) => ReactNode,
  logic: Logic satisfies (props: { params: LogicParams }) => ReactNode,
  lookup: Lookup satisfies (props: { params: LookupParams }) => ReactNode,
  network: Network satisfies (props: { params: NetworkParams }) => ReactNode,
  chance: Chance satisfies (props: { params: ChanceParams }) => ReactNode,
  notes: Notes satisfies (props: { params: NotesParams }) => ReactNode,
  truss: Truss satisfies (props: { params: TrussParams }) => ReactNode,
  'box-diagram': BoxDiagram satisfies (props: { params: BoxDiagramParams }) => ReactNode,
}
