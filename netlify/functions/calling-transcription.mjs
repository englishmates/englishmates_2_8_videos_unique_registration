import { withLambda } from '@netlify/aws-lambda-compat';
import 'firebase-admin';
import legacyHandler from '../lambda-handlers/calling-transcription.js';

export default withLambda(legacyHandler.handler);
