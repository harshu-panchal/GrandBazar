import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { seedSystemAdminRoles } from '../services/admin/systemRoleSeedService.js';

dotenv.config();

// Role definitions live in services/admin/systemRoleSeedService.js so the
// same seed list can also be triggered on-demand (see roleController.js'
// ensureSystemRoles) instead of only ever running once at boot.

const connectDB = async () => {
    try {
        const mongoUri = process.env.MONGO_URI;
        
        if (!mongoUri) {
            throw new Error('MONGO_URI environment variable is not defined');
        }

        const options = {
            // Home page fans out ~8 parallel requests; a 10-socket pool queued them.
            maxPoolSize: parseInt(process.env.MONGO_MAX_POOL_SIZE || "30", 10),
            minPoolSize: 5,
            // Default (0) waits forever for a free connection: under overload the wait queue grew
            // without bound and the API never drained. Fail queued queries fast so they shed instead.
            waitQueueTimeoutMS: parseInt(process.env.MONGO_WAIT_QUEUE_TIMEOUT_MS || "10000", 10),
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 45000,
            retryWrites: true,
            w: 'majority',
        };

        await mongoose.connect(mongoUri, options);

        // Fire-and-forget: don't block the boot if seeding fails.
        seedSystemAdminRoles().catch((err) =>
            console.warn('Admin role seed skipped:', err?.message || err),
        );

        // Connection event listeners
        mongoose.connection.on('disconnected', () => {
            console.warn('⚠ MongoDB disconnected');
        });

        mongoose.connection.on('error', (err) => {
            console.error('✗ MongoDB connection error:', err.message);
        });

    } catch (error) {
        console.error('✗ MongoDB connection failed:', error.message);
        process.exit(1);
    }
};

export default connectDB;