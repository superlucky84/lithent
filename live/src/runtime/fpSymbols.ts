import { pipe, pipeWithDeps } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withEffect,
  withGuard,
  render,
  defineAction,
} from '@lithent/fp';
import { symbolNames as names, symbolValues as values } from './symbols';

const pipeline = {
  pipe,
  pipeWithDeps,
  component,
  withState,
  withDerived,
  withActions,
  withEffect,
  withGuard,
  render,
  defineAction,
};
export const symbolNames = [...names, ...Object.keys(pipeline)];
export const symbolValues = [...values, ...Object.values(pipeline)];
